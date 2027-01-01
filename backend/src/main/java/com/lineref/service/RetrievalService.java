package com.lineref.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lineref.domain.CodeChunkEntity;
import com.lineref.dto.ApiDtos;
import com.lineref.repo.CodeChunkRepo;
import com.lineref.util.TextUtils;
import org.springframework.stereotype.Service;

import java.util.*;
import java.util.Locale;
import java.util.stream.Collectors;

@Service
public class RetrievalService {

    private final CodeChunkRepo codeChunkRepo;
    private final ObjectMapper objectMapper;

    public RetrievalService(CodeChunkRepo codeChunkRepo, ObjectMapper objectMapper) {
        this.codeChunkRepo = codeChunkRepo;
        this.objectMapper = objectMapper;
    }

    public ApiDtos.SearchResponse search(String repoId, String query, ApiDtos.QueryOptionsDto options, String symbolKind, String file) {
        long t0 = System.currentTimeMillis();
        List<CodeChunkEntity> chunks = codeChunkRepo.findByRepoId(repoId);
        if (symbolKind != null && !symbolKind.isBlank()) {
            chunks = chunks.stream().filter(c -> symbolKind.equals(c.getSymbolKind())).toList();
        }
        if (file != null && !file.isBlank()) {
            chunks = chunks.stream().filter(c -> file.equals(c.getFilePath())).toList();
        }

        int topK = options != null && options.topK() != null ? clamp(options.topK(), 1, 30) : 8;
        double vectorWeight = options != null && options.vectorWeight() != null ? clamp(options.vectorWeight(), 0, 1) : 0.0;
        boolean diversify = options == null || options.diversify() == null || options.diversify();
        boolean multiQuery = options == null || options.multiQuery() == null || options.multiQuery();

        List<String> terms = TextUtils.tokenize(query).stream().distinct().limit(16).toList();
        List<String> expanded = multiQuery ? expandQueries(query, terms) : List.of(query);
        Map<String, Scored> byId = new HashMap<>();

        for (String q : expanded) {
            List<String> qTerms = TextUtils.tokenize(q);
            for (CodeChunkEntity c : chunks) {
                Scored s = score(c, qTerms, vectorWeight);
                byId.merge(c.getId(), s, (a, b) -> a.rrf() >= b.rrf() ? a : b);
            }
        }

        List<Scored> ranked = new ArrayList<>(byId.values());
        ranked.sort(Comparator.comparingDouble(Scored::rrf).reversed());
        if (diversify) ranked = mmr(ranked, topK);
        else if (ranked.size() > topK) ranked = ranked.subList(0, topK);

        List<ApiDtos.RetrievedChunkDto> results = new ArrayList<>();
        for (int i = 0; i < ranked.size(); i++) {
            Scored s = ranked.get(i);
            results.add(toRetrieved(s, i + 1));
        }

        long latency = System.currentTimeMillis() - t0;
        ApiDtos.RetrievalDiagnosticsDto diagnostics = diagnostics(terms, expanded, results, latency);
        Map<String, String> filters = new LinkedHashMap<>();
        if (symbolKind != null && !symbolKind.isBlank()) filters.put("symbolKind", symbolKind);
        if (file != null && !file.isBlank()) filters.put("file", file);
        return new ApiDtos.SearchResponse(query, results, diagnostics, latency, filters);
    }

    public ApiDtos.RetrievalDiagnosticsDto diagnosticsFor(String query, List<ApiDtos.RetrievedChunkDto> results, long latencyMs) {
        List<String> terms = TextUtils.tokenize(query).stream().distinct().limit(16).toList();
        return diagnostics(terms, List.of(query), results, latencyMs);
    }

    private ApiDtos.RetrievalDiagnosticsDto diagnostics(List<String> terms, List<String> expanded,
                                                        List<ApiDtos.RetrievedChunkDto> results, long latencyMs) {
        Set<String> files = new LinkedHashSet<>();
        Set<String> symbols = new LinkedHashSet<>();
        double sum = 0;
        double top = 0;
        for (ApiDtos.RetrievedChunkDto r : results) {
            files.add(r.chunk().filePath());
            symbols.add(r.chunk().symbolName());
            sum += r.rrfScore();
            top = Math.max(top, r.rrfScore());
        }
        double avg = results.isEmpty() ? 0 : sum / results.size();
        String confidence = top >= 0.03 || (results.size() >= 3 && avg >= 0.015) ? "high"
                : (top >= 0.015 || !results.isEmpty() ? "medium" : "low");
        return new ApiDtos.RetrievalDiagnosticsDto(terms, expanded, results.size(), files.size(), symbols.size(), avg, top, confidence);
    }

    private Scored score(CodeChunkEntity c, List<String> terms, double vectorWeight) {
        String hay = (c.getSymbolName() + "\n" + c.getFilePath() + "\n" + c.getHeaderContext() + "\n" + safe(c.getContent())).toLowerCase(Locale.ROOT);
        String symbol = safe(c.getSymbolName()).toLowerCase(Locale.ROOT);
        String path = safe(c.getFilePath()).toLowerCase(Locale.ROOT);
        double bm25 = 0;
        double symbolBoost = 0;
        List<String> matched = new ArrayList<>();
        for (String t : terms) {
            if (t.isBlank()) continue;
            int tf = countOccurrences(hay, t);
            if (tf > 0) {
                bm25 += 1.2 + Math.log(1 + tf);
                matched.add(t);
            }
            if (symbol.equals(t) || symbol.contains(t)) symbolBoost += 2.5;
            else if (symbol.contains(t) || t.contains(symbol)) symbolBoost += 0.8;
            if (path.contains(t)) symbolBoost += 0.3;
        }
        // small kind/file-path intent bias
        if (hay.contains("readme") && terms.stream().anyMatch(t -> t.contains("setup") || t.contains("architecture"))) bm25 += 0.4;

        double vector = cosineFromJson(c.getEmbeddingJson(), null); // no query embedding in this skeleton
        double lexical = bm25 + symbolBoost;
        double rrf;
        String source;
        if (c.isHasEmbedding() && vector > 0) {
            rrf = (1.0 - vectorWeight) * normalize(lexical) + vectorWeight * vector;
            source = "hybrid";
        } else {
            rrf = normalize(lexical);
            source = "lexical";
        }
        return new Scored(c, bm25, vector, symbolBoost, rrf, source, matched);
    }

    private List<String> expandQueries(String query, List<String> terms) {
        LinkedHashSet<String> out = new LinkedHashSet<>();
        out.add(query);
        if (terms.size() > 4) {
            out.add(String.join(" ", terms.subList(0, Math.min(4, terms.size()))));
            out.add(String.join(" ", terms.subList(Math.max(0, terms.size() - 4), terms.size())));
        }
        // split on "and"/"or" for compound questions
        for (String part : query.split("(?i)\\b(and|or|then)\\b")) {
            String p = part.trim();
            if (p.length() > 12 && p.split("\\s+").length >= 2) out.add(p);
        }
        return out.stream().limit(4).toList();
    }

    private List<Scored> mmr(List<Scored> ranked, int topK) {
        if (ranked.size() <= topK) return ranked;
        List<Scored> selected = new ArrayList<>();
        List<Scored> remaining = new ArrayList<>(ranked);
        while (selected.size() < topK && !remaining.isEmpty()) {
            Scored best = null;
            double bestScore = -999;
            for (Scored cand : remaining) {
                double redundancy = 0;
                for (Scored sel : selected) {
                    redundancy = Math.max(redundancy, jaccard(tokens(sel.chunk()), tokens(cand.chunk())));
                }
                double mmr = 0.75 * cand.rrf() - 0.25 * redundancy;
                if (mmr > bestScore) { bestScore = mmr; best = cand; }
            }
            if (best == null) break;
            selected.add(best);
            remaining.remove(best);
        }
        return selected;
    }

    private static Set<String> tokens(CodeChunkEntity c) {
        return new HashSet<>(TextUtils.tokenize(safe(c.getSymbolName()) + " " + safe(c.getFilePath()) + " " + safe(c.getContent())));
    }

    private static double jaccard(Set<String> a, Set<String> b) {
        if (a.isEmpty() || b.isEmpty()) return 0;
        Set<String> inter = new HashSet<>(a);
        inter.retainAll(b);
        Set<String> union = new HashSet<>(a);
        union.addAll(b);
        return union.isEmpty() ? 0 : (double) inter.size() / union.size();
    }

    private ApiDtos.RetrievedChunkDto toRetrieved(Scored s, int rank) {
        return new ApiDtos.RetrievedChunkDto(toChunkDto(s.chunk()), s.bm25(), s.vector(), s.symbolBoost(), s.rrf(), rank, s.source(), null, s.matched());
    }

    public ApiDtos.CodeChunkDto toChunkDto(CodeChunkEntity c) {
        return new ApiDtos.CodeChunkDto(
                c.getId(), c.getRepoId(), c.getFilePath(), c.getLanguage(), c.getSymbolName(), c.getSymbolKind(),
                c.getStartLine(), c.getEndLine(), c.getContent(), c.getHeaderContext(),
                readStringList(c.getImportsJson()), readStringList(c.getIdentifiersJson()),
                c.getContentHash(), c.getTokenEstimate(), c.isHasEmbedding()
        );
    }

    private List<String> readStringList(String json) {
        if (json == null || json.isBlank()) return List.of();
        try {
            return objectMapper.readValue(json, new TypeReference<List<String>>() {});
        } catch (Exception e) {
            return List.of();
        }
    }

    private static double cosineFromJson(String embeddingJson, float[] query) {
        if (embeddingJson == null || query == null) return 0;
        return 0;
    }

    private static double normalize(double lexical) {
        if (lexical <= 0) return 0;
        return 1.0 / (1.0 + Math.exp(-(lexical - 2.5) / 2.0)) * 0.05;
    }

    private static int countOccurrences(String hay, String needle) {
        if (needle.isEmpty()) return 0;
        int count = 0;
        int idx = 0;
        while ((idx = hay.indexOf(needle, idx)) >= 0) { count++; idx += needle.length(); if (count > 20) break; }
        return count;
    }

    private static int clamp(int v, int min, int max) { return Math.max(min, Math.min(max, v)); }
    private static double clamp(double v, double min, double max) { return Math.max(min, Math.min(max, v)); }
    private static String safe(String s) { return s == null ? "" : s; }

    private record Scored(CodeChunkEntity chunk, double bm25, double vector, double symbolBoost, double rrf, String source, List<String> matched) {}
}

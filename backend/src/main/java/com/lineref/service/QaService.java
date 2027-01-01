package com.lineref.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lineref.dto.ApiDtos;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
public class QaService {

    private final RetrievalService retrievalService;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();

    @Value("${lineref.gemini.api-key:}")
    private String geminiApiKey;

    @Value("${lineref.gemini.model:gemini-2.5-flash}")
    private String geminiModel;

    public QaService(RetrievalService retrievalService, ObjectMapper objectMapper) {
        this.retrievalService = retrievalService;
        this.objectMapper = objectMapper;
    }

    public ApiDtos.AskResponse ask(String repoId, String question, ApiDtos.QueryOptionsDto options, ApiDtos.QueryFocusScopeDto focusScope) {
        long t0 = System.currentTimeMillis();
        ApiDtos.SearchResponse search = retrievalService.search(repoId, question, options, null,
                focusScope != null ? focusScope.filePath() : null);
        List<ApiDtos.RetrievedChunkDto> retrieved = search.results();
        List<ApiDtos.CitationDto> citations = buildCitations(retrieved);

        String answer;
        boolean notFound = false;
        String mode = (retrieved.stream().anyMatch(r -> r.chunk().hasEmbedding())) ? "hybrid" : "lexical";

        if (retrieved.isEmpty()) {
            answer = "I couldn't find relevant indexed code for that question. Try naming a symbol, file, or config key.";
            notFound = true;
        } else if (geminiApiKey != null && !geminiApiKey.isBlank()) {
            answer = callGemini(question, retrieved);
        } else {
            answer = groundedFallback(question, retrieved);
        }

        long latency = System.currentTimeMillis() - t0;
        String now = java.time.Instant.now().toString();
        ApiDtos.QaMessageDto user = new ApiDtos.QaMessageDto(
                "msg_" + UUID.randomUUID(), "user", question, now,
                List.of(), List.of(), mode, false, 0L, options, focusScope, search.diagnostics());
        ApiDtos.QaMessageDto assistant = new ApiDtos.QaMessageDto(
                "msg_" + UUID.randomUUID(), "assistant", answer, now,
                citations, retrieved, mode, notFound, latency, options, focusScope, search.diagnostics());
        return new ApiDtos.AskResponse(user, assistant);
    }

    private List<ApiDtos.CitationDto> buildCitations(List<ApiDtos.RetrievedChunkDto> retrieved) {
        List<ApiDtos.CitationDto> out = new ArrayList<>();
        int i = 1;
        for (ApiDtos.RetrievedChunkDto r : retrieved) {
            var c = r.chunk();
            out.add(new ApiDtos.CitationDto("c" + i++, c.filePath(), c.startLine(), c.endLine(), c.symbolName(), true, c.id()));
            if (out.size() >= 8) break;
        }
        return out;
    }

    private String groundedFallback(String question, List<ApiDtos.RetrievedChunkDto> retrieved) {
        StringBuilder sb = new StringBuilder();
        sb.append("Grounded answer (extractive mode; configure `GEMINI_API_KEY` for synthesis):\n\n");
        ApiDtos.RetrievedChunkDto top = retrieved.get(0);
        sb.append("Top match: `").append(top.chunk().symbolName()).append("` in `")
                .append(top.chunk().filePath()).append(":").append(top.chunk().startLine())
                .append("-").append(top.chunk().endLine()).append("`.\n\n");
        sb.append("Relevant evidence:\n");
        for (int i = 0; i < Math.min(3, retrieved.size()); i++) {
            ApiDtos.RetrievedChunkDto r = retrieved.get(i);
            sb.append("- `").append(r.chunk().filePath()).append(":").append(r.chunk().startLine())
                    .append("-").append(r.chunk().endLine()).append("` — ").append(r.chunk().symbolName())
                    .append(" (").append(r.chunk().symbolKind()).append(")\n");
        }
        sb.append("\nQuestion: ").append(question).append("\n");
        sb.append("\nUse the cited line ranges above to verify the exact behavior.");
        return sb.toString();
    }

    private String callGemini(String question, List<ApiDtos.RetrievedChunkDto> retrieved) {
        try {
            String context = buildContext(retrieved);
            String prompt = "You are LineRef, a grounded codebase assistant. Answer using ONLY the provided code context. " +
                    "Cite sources inline as `path:start-end`. If context is insufficient, say so explicitly.\n\n" +
                    "Question:\n" + question + "\n\nContext:\n" + context;

            Map<String, Object> body = Map.of(
                    "contents", List.of(Map.of("parts", List.of(Map.of("text", prompt)))),
                    "generationConfig", Map.of("temperature", 0.2, "maxOutputTokens", 800)
            );
            String json = objectMapper.writeValueAsString(body);
            String url = "https://generativelanguage.googleapis.com/v1beta/models/" + geminiModel + ":generateContent?key=" + geminiApiKey;
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(30))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(json))
                    .build();
            HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() / 100 != 2) {
                return groundedFallback(question, retrieved) + "\n\n(Gemini call failed with HTTP " + resp.statusCode() + "; showing grounded extractive fallback.)";
            }
            JsonNode root = objectMapper.readTree(resp.body());
            JsonNode text = root.at("/candidates/0/content/parts/0/text");
            if (text.isMissingNode() || text.asText().isBlank()) {
                return groundedFallback(question, retrieved);
            }
            return text.asText();
        } catch (Exception e) {
            return groundedFallback(question, retrieved) + "\n\n(Gemini call failed: " + e.getClass().getSimpleName() + ")";
        }
    }

    private String buildContext(List<ApiDtos.RetrievedChunkDto> retrieved) {
        StringBuilder sb = new StringBuilder();
        int budget = 12000;
        for (ApiDtos.RetrievedChunkDto r : retrieved) {
            var c = r.chunk();
            String block = "FILE: " + c.filePath() + ":" + c.startLine() + "-" + c.endLine() +
                    "\nSYMBOL: " + c.symbolName() + " (" + c.symbolKind() + ")\n" + c.content() + "\n\n";
            if (sb.length() + block.length() > budget) break;
            sb.append(block);
        }
        return sb.toString();
    }
}

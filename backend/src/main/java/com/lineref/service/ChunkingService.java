package com.lineref.service;

import com.lineref.domain.CodeChunkEntity;
import com.lineref.util.TextUtils;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class ChunkingService {

    private static final Pattern SYMBOL = Pattern.compile(
            "(?m)^\\s*(export\\s+)?(public|private|protected|static|async|final|def|func|function|class|interface|type|enum|struct)\\s+([A-Za-z_][A-Za-z0-9_]*)"
    );
    private static final Pattern IMPORT = Pattern.compile("(?m)^\\s*(import\\s+.+|from\\s+.+|#include\\s+.+|using\\s+.+)$");

    public List<CodeChunkEntity> chunkFile(String repoId, String path, String language, String content, String contentHash) {
        List<CodeChunkEntity> chunks = new ArrayList<>();
        if (content == null || content.isBlank()) return chunks;

        // Doc/config files: split by headings or fixed windows.
        if (isDocLike(language, path)) {
            chunks.addAll(chunkByWindow(repoId, path, language, content, contentHash, 120));
            return chunks;
        }

        List<SymbolBoundary> boundaries = findBoundaries(content);
        if (boundaries.isEmpty()) {
            chunks.addAll(chunkByWindow(repoId, path, language, content, contentHash, 120));
            return chunks;
        }

        String[] lines = content.split("\n", -1);
        for (int i = 0; i < boundaries.size(); i++) {
            SymbolBoundary b = boundaries.get(i);
            int start = b.line;
            int end = (i + 1 < boundaries.size()) ? Math.max(start, boundaries.get(i + 1).line - 1) : lines.length;
            end = clampEnd(lines, start, end);
            if (end < start) continue;
            String chunkContent = slice(lines, start, end);
            CodeChunkEntity c = base(repoId, path, language, contentHash, start, end, b.name, b.kind, chunkContent);
            chunks.add(c);
        }
        if (chunks.isEmpty()) {
            chunks.addAll(chunkByWindow(repoId, path, language, content, contentHash, 120));
        }
        return chunks;
    }

    private List<CodeChunkEntity> chunkByWindow(String repoId, String path, String language, String content, String contentHash, int window) {
        String[] lines = content.split("\n", -1);
        List<CodeChunkEntity> out = new ArrayList<>();
        int start = 1;
        int idx = 0;
        while (start <= lines.length) {
            int end = Math.min(lines.length, start + window - 1);
            String slice = slice(lines, start, end);
            String symbol = deriveWindowSymbol(path, lines, start);
            String kind = isDocLike(language, path) ? "doc_section" : (path.contains("config") ? "config" : "module");
            CodeChunkEntity c = base(repoId, path, language, contentHash, start, end, symbol + (idx == 0 ? "" : " (" + (idx + 1) + ")"), kind, slice);
            out.add(c);
            idx++;
            if (end == lines.length) break;
            start = end + 1;
        }
        return out;
    }

    private CodeChunkEntity base(String repoId, String path, String language, String contentHash,
                                 int start, int end, String symbolName, String symbolKind, String content) {
        CodeChunkEntity c = new CodeChunkEntity();
        c.setRepoId(repoId);
        c.setFilePath(path);
        c.setLanguage(language);
        c.setSymbolName(symbolName);
        c.setSymbolKind(symbolKind);
        c.setStartLine(start);
        c.setEndLine(end);
        c.setContent(content);
        c.setHeaderContext(path + ":" + start + "-" + end + " " + symbolName);
        c.setImportsJson(toJsonArray(extractImports(content)));
        c.setIdentifiersJson(toJsonArray(extractIdentifiers(symbolName, content)));
        c.setContentHash(contentHash);
        c.setTokenEstimate(Math.max(1, content.length() / 4));
        c.setHasEmbedding(false);
        c.setId(repoId + ":" + path + ":" + symbolKind + ":" + symbolName + ":" + start + ":" + end);
        return c;
    }

    private List<SymbolBoundary> findBoundaries(String content) {
        List<SymbolBoundary> out = new ArrayList<>();
        Matcher m = SYMBOL.matcher(content);
        while (m.find()) {
            String kw = m.group(2) == null ? "" : m.group(2).toLowerCase(Locale.ROOT);
            String name = m.group(3);
            String kind = switch (kw) {
                case "class" -> "class";
                case "interface" -> "interface";
                case "type", "enum", "struct" -> "type";
                case "def", "func", "function" -> "function";
                default -> "method";
            };
            // Heuristic: top-level function/class detection.
            if ("method".equals(kind) && ("function".equals(kw) || "def".equals(kw) || "func".equals(kw))) kind = "function";
            int line = 1 + (int) content.substring(0, m.start()).chars().filter(ch -> ch == '\n').count();
            out.add(new SymbolBoundary(line, name, kind));
        }
        return out;
    }

    private List<String> extractImports(String content) {
        List<String> out = new ArrayList<>();
        Matcher m = IMPORT.matcher(content);
        while (m.find()) {
            String v = m.group(1).trim();
            if (v.length() > 200) v = v.substring(0, 200);
            if (!out.contains(v)) out.add(v);
            if (out.size() >= 20) break;
        }
        return out;
    }

    private List<String> extractIdentifiers(String symbolName, String content) {
        List<String> out = new ArrayList<>();
        out.add(symbolName.toLowerCase(Locale.ROOT));
        for (String t : TextUtils.tokenize(content)) {
            if (t.length() < 3 || t.length() > 64) continue;
            if (!out.contains(t)) out.add(t);
            if (out.size() >= 40) break;
        }
        return out;
    }

    private static String deriveWindowSymbol(String path, String[] lines, int start) {
        for (int i = start - 1; i < Math.min(lines.length, start + 8); i++) {
            String t = lines[i].trim();
            if (t.startsWith("#")) return t.replaceFirst("^#+\\s*", "").trim();
            if (!t.isEmpty()) return t.length() > 60 ? t.substring(0, 60) : t;
        }
        String name = path.contains("/") ? path.substring(path.lastIndexOf('/') + 1) : path;
        return name;
    }

    private static boolean isDocLike(String language, String path) {
        String p = path.toLowerCase(Locale.ROOT);
        return "markdown".equals(language) || "yaml".equals(language) || "json".equals(language)
                || p.endsWith(".md") || p.endsWith(".yml") || p.endsWith(".yaml") || p.endsWith(".env") || p.contains("readme");
    }

    private static int clampEnd(String[] lines, int start, int proposedEnd) {
        int end = Math.min(lines.length, Math.max(start, proposedEnd));
        // Trim trailing blank lines.
        while (end > start && lines[end - 1].trim().isEmpty()) end--;
        return end;
    }

    private static String slice(String[] lines, int start1, int end1) {
        StringBuilder sb = new StringBuilder();
        for (int i = start1 - 1; i < end1 && i < lines.length; i++) {
            if (sb.length() > 0) sb.append('\n');
            sb.append(lines[i]);
        }
        return sb.toString();
    }

    private static String toJsonArray(List<String> values) {
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < values.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append('"').append(values.get(i).replace("\\", "\\\\").replace("\"", "\\\"")).append('"');
        }
        sb.append(']');
        return sb.toString();
    }

    private record SymbolBoundary(int line, String name, String kind) {}
}

package com.lineref.util;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

public final class TextUtils {
    private static final Pattern TOKEN_RE = Pattern.compile("[A-Za-z0-9_./:-]{2,}");
    private TextUtils() {}

    public static String sha256(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 unavailable", e);
        }
    }

    public static String slugify(String name) {
        if (name == null) return "repo-" + System.currentTimeMillis();
        String base = name.toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9]+", "-")
                .replaceAll("^-+|-+$", "");
        if (base.isEmpty()) base = "repo-" + System.currentTimeMillis();
        return base.length() > 48 ? base.substring(0, 48) : base;
    }

    public static List<String> tokenize(String text) {
        List<String> out = new ArrayList<>();
        if (text == null || text.isBlank()) return out;
        var m = TOKEN_RE.matcher(text.toLowerCase(Locale.ROOT));
        while (m.find()) out.add(m.group());
        return out;
    }

    public static String detectLanguage(String path) {
        String p = path.toLowerCase(Locale.ROOT);
        if (p.endsWith(".ts") || p.endsWith(".tsx")) return "typescript";
        if (p.endsWith(".js") || p.endsWith(".jsx")) return "javascript";
        if (p.endsWith(".java")) return "java";
        if (p.endsWith(".py")) return "python";
        if (p.endsWith(".go")) return "go";
        if (p.endsWith(".md")) return "markdown";
        if (p.endsWith(".json")) return "json";
        if (p.endsWith(".yml") || p.endsWith(".yaml")) return "yaml";
        if (p.endsWith(".xml")) return "xml";
        if (p.endsWith(".sql")) return "sql";
        if (p.endsWith(".env") || p.contains(".env")) return "env";
        return "text";
    }

    public static int lineCount(String content) {
        if (content == null || content.isEmpty()) return 0;
        int lines = 1;
        for (int i = 0; i < content.length(); i++) if (content.charAt(i) == '\n') lines++;
        return lines;
    }
}

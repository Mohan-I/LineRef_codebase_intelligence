package com.lineref.service;

import com.lineref.domain.CodeChunkEntity;
import com.lineref.domain.RepoFileEntity;
import com.lineref.domain.RepositoryEntity;
import com.lineref.dto.ApiDtos;
import com.lineref.repo.CodeChunkRepo;
import com.lineref.repo.MessageRepo;
import com.lineref.repo.RepoFileRepo;
import com.lineref.repo.RepositoryRepo;
import com.lineref.util.TextUtils;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.*;
import java.util.Locale;
import java.util.stream.Collectors;

@Service
public class IndexingService {

    private final RepositoryRepo repositoryRepo;
    private final RepoFileRepo repoFileRepo;
    private final CodeChunkRepo codeChunkRepo;
    private final MessageRepo messageRepo;
    private final ChunkingService chunkingService;
    private final IngestionStatusService statusService;

    public IndexingService(RepositoryRepo repositoryRepo, RepoFileRepo repoFileRepo,
                           CodeChunkRepo codeChunkRepo, MessageRepo messageRepo,
                           ChunkingService chunkingService, IngestionStatusService statusService) {
        this.repositoryRepo = repositoryRepo;
        this.repoFileRepo = repoFileRepo;
        this.codeChunkRepo = codeChunkRepo;
        this.messageRepo = messageRepo;
        this.chunkingService = chunkingService;
        this.statusService = statusService;
    }

    @Transactional
    public RepositoryEntity createRepoShell(String name, String sourceType, String sourceUrl, String branch, String description) {
        Instant now = Instant.now();
        String id = uniqueId(TextUtils.slugify(name));
        RepositoryEntity e = new RepositoryEntity();
        e.setId(id);
        e.setName(name == null || name.isBlank() ? id : name.trim());
        e.setSourceType(sourceType);
        e.setSourceUrl(sourceUrl);
        e.setBranch(branch);
        e.setDescription(description);
        e.setCreatedAt(now);
        e.setUpdatedAt(now);
        return repositoryRepo.save(e);
    }

    @Async("indexingExecutor")
    @Transactional
    public void indexAsync(String repoId, List<ApiDtos.UploadFileDto> incoming, boolean computeEmbeddings) {
        try {
            statusService.update(repoId, "running", 5, "scanning", "Scanning files...");
            ApiDtos.ReindexDiffDto diff = reindex(repoId, incoming, computeEmbeddings);
            statusService.update(repoId, "completed", 100, "done",
                    "Indexed. +" + diff.added().size() + " ~" + diff.modified().size() + " -" + diff.removed().size());
        } catch (Exception e) {
            statusService.update(repoId, "failed", 100, "error", e.getMessage() == null ? "Indexing failed" : e.getMessage());
        }
    }

    @Transactional
    public ApiDtos.ReindexDiffDto reindex(String repoId, List<ApiDtos.UploadFileDto> incoming, boolean computeEmbeddings) {
        RepositoryEntity repo = repositoryRepo.findById(repoId).orElseThrow(() -> new NoSuchElementException("Repository not found"));
        Map<String, RepoFileEntity> existing = repoFileRepo.findByRepoIdOrderByPathAsc(repoId).stream()
                .collect(Collectors.toMap(RepoFileEntity::getPath, f -> f, (a, b) -> a, LinkedHashMap::new));

        Map<String, ApiDtos.UploadFileDto> next = new LinkedHashMap<>();
        for (ApiDtos.UploadFileDto f : incoming) {
            if (f == null || f.path() == null || f.content() == null) continue;
            String clean = sanitizePath(f.path());
            if (clean == null) continue;
            next.put(clean, new ApiDtos.UploadFileDto(clean, f.content()));
        }

        List<String> added = new ArrayList<>();
        List<String> modified = new ArrayList<>();
        List<String> removed = new ArrayList<>();
        int unchanged = 0;
        int rebuilt = 0;
        Instant now = Instant.now();

        // removals
        for (String oldPath : new ArrayList<>(existing.keySet())) {
            if (!next.containsKey(oldPath)) {
                removed.add(oldPath);
                codeChunkRepo.deleteAll(codeChunkRepo.findByRepoIdAndFilePathOrderByStartLineAsc(repoId, oldPath));
                repoFileRepo.delete(existing.get(oldPath));
            }
        }

        int i = 0;
        for (var entry : next.entrySet()) {
            i++;
            String path = entry.getKey();
            String content = entry.getValue().content();
            String hash = TextUtils.sha256(content);
            RepoFileEntity prev = existing.get(path);
            if (prev != null && hash.equals(prev.getContentHash())) {
                unchanged++;
            } else {
                if (prev == null) {
                    added.add(path);
                } else {
                    modified.add(path);
                    codeChunkRepo.deleteAll(codeChunkRepo.findByRepoIdAndFilePathOrderByStartLineAsc(repoId, path));
                    repoFileRepo.delete(prev);
                }
                RepoFileEntity file = new RepoFileEntity();
                file.setRepoId(repoId);
                file.setPath(path);
                file.setLanguage(TextUtils.detectLanguage(path));
                file.setContent(content);
                file.setContentHash(hash);
                file.setSizeBytes(content.getBytes(java.nio.charset.StandardCharsets.UTF_8).length);
                file.setLineCount(TextUtils.lineCount(content));
                file.setUpdatedAt(now);
                repoFileRepo.save(file);

                List<CodeChunkEntity> chunks = chunkingService.chunkFile(repoId, path, file.getLanguage(), content, hash);
                rebuilt += chunks.size();
                codeChunkRepo.saveAll(chunks);
            }
            if (i % 10 == 0) {
                int pct = 10 + (int) (70.0 * i / Math.max(1, next.size()));
                statusService.update(repoId, "running", pct, "chunking", "Processed " + i + "/" + next.size() + " files...");
            }
        }

        // Embeddings: intentionally deferred to an embedding worker (Gemini / pgvector pipeline).
        int embeddingsComputed = 0;
        String embeddingError = computeEmbeddings ? "Embedding worker not configured in this Spring build. Lexical BM25 + symbol retrieval is active." : null;

        repo.setUpdatedAt(now);
        repo.setLastIndexedAt(now);
        repositoryRepo.save(repo);

        return new ApiDtos.ReindexDiffDto(now.toString(), added, modified, removed, unchanged, rebuilt, embeddingsComputed, embeddingError);
    }

    @Transactional
    public void deleteRepo(String repoId) {
        messageRepo.deleteByRepoId(repoId);
        codeChunkRepo.deleteByRepoId(repoId);
        repoFileRepo.deleteByRepoId(repoId);
        repositoryRepo.deleteById(repoId);
    }

    @Transactional
    public void clearMessages(String repoId) {
        messageRepo.deleteByRepoId(repoId);
    }

    @Transactional
    public boolean deleteFile(String repoId, String path) {
        return repoFileRepo.findByRepoIdAndPath(repoId, path).map(f -> {
            codeChunkRepo.deleteAll(codeChunkRepo.findByRepoIdAndFilePathOrderByStartLineAsc(repoId, path));
            repoFileRepo.delete(f);
            repositoryRepo.findById(repoId).ifPresent(repo -> {
                repo.setUpdatedAt(java.time.Instant.now());
                repositoryRepo.save(repo);
            });
            return true;
        }).orElse(false);
    }

    @Transactional(readOnly = true)
    public ApiDtos.RepoSummaryDto toSummary(RepositoryEntity repo) {
        List<RepoFileEntity> files = repoFileRepo.findByRepoIdOrderByPathAsc(repo.getId());
        long chunks = codeChunkRepo.countByRepoId(repo.getId());
        long embedded = codeChunkRepo.countEmbeddedByRepoId(repo.getId());
        Map<String, Integer> langs = new LinkedHashMap<>();
        int totalLines = 0;
        for (RepoFileEntity f : files) {
            langs.merge(f.getLanguage(), 1, Integer::sum);
            totalLines += f.getLineCount();
        }
        List<String> suggested = buildSuggestedQueries(repo.getName(), repoFileRepo.findByRepoIdOrderByPathAsc(repo.getId()),
                codeChunkRepo.findByRepoId(repo.getId()));
        return new ApiDtos.RepoSummaryDto(
                repo.getId(), repo.getName(), repo.getSourceType(), repo.getSourceUrl(), repo.getBranch(),
                repo.getDescription(), files.size(), (int) chunks, (int) embedded, totalLines, langs,
                repo.getCreatedAt().toString(), repo.getUpdatedAt().toString(),
                null, 0, suggested
        );
    }

    private List<String> buildSuggestedQueries(String name, List<RepoFileEntity> files, List<CodeChunkEntity> chunks) {
        List<String> q = new ArrayList<>();
        chunks.stream().filter(c -> "function".equals(c.getSymbolKind()) || "method".equals(c.getSymbolKind())).findFirst()
                .ifPresent(c -> q.add("How does " + c.getSymbolName() + "() work and what files does it interact with?"));
        chunks.stream().filter(c -> "config".equals(c.getSymbolKind()) || c.getFilePath().contains("config")).findFirst()
                .ifPresent(c -> q.add("Which configuration options are defined in " + c.getFilePath() + "?"));
        files.stream().map(RepoFileEntity::getPath).filter(p -> p.toLowerCase(Locale.ROOT).contains("readme")).findFirst()
                .ifPresent(p -> q.add("Summarize the architecture and setup steps described in " + p + "."));
        q.add("Does " + name + " implement a Kubernetes Helm chart autoscaler?");
        return q.stream().limit(5).toList();
    }

    private String uniqueId(String base) {
        String id = base;
        int n = 2;
        while (repositoryRepo.existsById(id)) {
            id = base + "-" + n;
            n++;
        }
        return id;
    }

    private static String sanitizePath(String raw) {
        if (raw == null) return null;
        String p = raw.replace('\\', '/').trim();
        if (p.isEmpty() || p.startsWith("/") || p.startsWith("../") || p.contains("/../") || p.contains("\0")) return null;
        // normalize simple ./
        while (p.startsWith("./")) p = p.substring(2);
        if (p.isEmpty()) return null;
        return p;
    }
}

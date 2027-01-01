package com.lineref.api;

import com.lineref.domain.CodeChunkEntity;
import com.lineref.domain.MessageEntity;
import com.lineref.domain.RepoFileEntity;
import com.lineref.domain.RepositoryEntity;
import com.lineref.dto.ApiDtos;
import com.lineref.repo.CodeChunkRepo;
import com.lineref.repo.MessageRepo;
import com.lineref.repo.RepoFileRepo;
import com.lineref.repo.RepositoryRepo;
import com.lineref.service.IndexingService;
import com.lineref.service.IngestionStatusService;
import com.lineref.service.QaService;
import com.lineref.service.RetrievalService;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.time.Instant;
import java.util.*;
import java.util.Locale;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api")
public class RepoController {

    private final RepositoryRepo repositoryRepo;
    private final RepoFileRepo repoFileRepo;
    private final CodeChunkRepo codeChunkRepo;
    private final MessageRepo messageRepo;
    private final IndexingService indexingService;
    private final IngestionStatusService statusService;
    private final RetrievalService retrievalService;
    private final QaService qaService;
    private final com.fasterxml.jackson.databind.ObjectMapper objectMapper;

    @Value("${lineref.gemini.api-key:}")
    private String geminiApiKey;
    @Value("${lineref.gemini.model:gemini-2.5-flash}")
    private String geminiModel;
    @Value("${lineref.gemini.embedding-model:text-embedding-004}")
    private String embeddingModel;

    public RepoController(RepositoryRepo repositoryRepo, RepoFileRepo repoFileRepo, CodeChunkRepo codeChunkRepo,
                          MessageRepo messageRepo, IndexingService indexingService, IngestionStatusService statusService,
                          RetrievalService retrievalService, QaService qaService,
                          com.fasterxml.jackson.databind.ObjectMapper objectMapper) {
        this.repositoryRepo = repositoryRepo;
        this.repoFileRepo = repoFileRepo;
        this.codeChunkRepo = codeChunkRepo;
        this.messageRepo = messageRepo;
        this.indexingService = indexingService;
        this.statusService = statusService;
        this.retrievalService = retrievalService;
        this.qaService = qaService;
        this.objectMapper = objectMapper;
    }

    @GetMapping("/config")
    public Map<String, Object> config() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("geminiConfigured", geminiApiKey != null && !geminiApiKey.isBlank());
        out.put("hasApiKey", geminiApiKey != null && !geminiApiKey.isBlank());
        out.put("retrievalMode", (geminiApiKey != null && !geminiApiKey.isBlank()) ? "hybrid-ready" : "lexical");
        out.put("models", Map.of("synthesis", geminiModel, "embedding", embeddingModel));
        out.put("filters", Map.of("maxFileSizeBytes", 524288, "maxFiles", 4000));
        return out;
    }

    @GetMapping("/repos")
    public ApiDtos.RepoListResponse listRepos() {
        List<ApiDtos.RepoSummaryDto> repos = repositoryRepo.findAllByOrderByUpdatedAtDesc().stream()
                .map(indexingService::toSummary)
                .toList();
        return new ApiDtos.RepoListResponse(repos);
    }

    @GetMapping("/repos/{repoId}")
    public ResponseEntity<?> getRepo(@PathVariable String repoId) {
        return repositoryRepo.findById(repoId).<ResponseEntity<?>>map(repo -> {
            ApiDtos.RepoSummaryDto summary = indexingService.toSummary(repo);
            List<ApiDtos.RepoFileDto> files = repoFileRepo.findByRepoIdOrderByPathAsc(repoId).stream()
                    .map(this::toFileDto).toList();
            List<ApiDtos.QaMessageDto> messages = messageRepo.findByRepoIdOrderByCreatedAtAsc(repoId).stream()
                    .map(this::toMessageDto).toList();
            return ResponseEntity.ok(new ApiDtos.RepoDetailResponse(summary, files, messages));
        }).orElseGet(() -> ResponseEntity.status(404).body(new ApiDtos.ErrorResponse("Repository not found")));
    }

    @GetMapping("/repos/{repoId}/chunks")
    public ResponseEntity<?> chunks(@PathVariable String repoId) {
        if (!repositoryRepo.existsById(repoId)) return ResponseEntity.status(404).body(new ApiDtos.ErrorResponse("Repository not found"));
        List<ApiDtos.CodeChunkDto> chunks = codeChunkRepo.findByRepoId(repoId).stream().map(retrievalService::toChunkDto).toList();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("total", chunks.size());
        out.put("filtered", chunks.size());
        out.put("chunks", chunks);
        return ResponseEntity.ok(out);
    }

    @GetMapping("/repos/{repoId}/file")
    public ResponseEntity<?> file(@PathVariable String repoId, @RequestParam String path) {
        Optional<RepoFileEntity> file = repoFileRepo.findByRepoIdAndPath(repoId, path);
        if (file.isEmpty()) return ResponseEntity.status(404).body(new ApiDtos.ErrorResponse("File not found"));
        List<ApiDtos.CodeChunkDto> chunks = codeChunkRepo.findByRepoIdAndFilePathOrderByStartLineAsc(repoId, path)
                .stream().map(retrievalService::toChunkDto).toList();
        return ResponseEntity.ok(new ApiDtos.FileResponse(toFileDto(file.get()), chunks));
    }

    @PostMapping("/repos/github")
    public ResponseEntity<?> importGithub(@RequestBody Map<String, Object> body) {
        String url = Objects.toString(body.get("url"), "").trim();
        if (url.isEmpty()) return ResponseEntity.badRequest().body(new ApiDtos.ErrorResponse("url is required"));
        // Minimal import: create repo shell and instruct client to use upload/sync flow.
        // Full GitHub fetch can be added via a GitHubService (Tree-sitter/async ingestion ready).
        String name = url.replaceAll("^https?://github.com/", "").replaceAll("/$", "");
        RepositoryEntity repo = indexingService.createRepoShell(name.isBlank() ? "github-repo" : name, "github", url, (String) body.get("branch"), "Imported from GitHub");
        statusService.update(repo.getId(), "idle", 0, "awaiting-files", "Repository created. Upload files or run sync to index content.");
        return ResponseEntity.ok(Map.of("summary", indexingService.toSummary(repo)));
    }

    @PostMapping("/repos/upload")
    public ResponseEntity<?> upload(@RequestBody ApiDtos.IngestRequest req) {
        if (req.files() == null || req.files().isEmpty()) {
            return ResponseEntity.badRequest().body(new ApiDtos.ErrorResponse("files are required"));
        }
        RepositoryEntity repo = indexingService.createRepoShell(
                req.name() == null ? "uploaded-repo" : req.name(), "upload", req.sourceUrl(), req.branch(), req.description());
        statusService.update(repo.getId(), "running", 5, "indexing", "Indexing files...");
        ApiDtos.ReindexDiffDto diff = indexingService.reindex(repo.getId(), req.files(), Boolean.TRUE.equals(req.computeEmbeddings()));
        statusService.update(repo.getId(), "completed", 100, "done", "Indexing complete.");
        RepositoryEntity refreshed = repositoryRepo.findById(repo.getId()).orElse(repo);
        return ResponseEntity.ok(Map.of("summary", withDiff(indexingService.toSummary(refreshed), diff)));
    }

    @PostMapping("/repos/{repoId}/reindex")
    public ResponseEntity<?> reindex(@PathVariable String repoId, @RequestBody(required = false) ApiDtos.IngestRequest req) {
        return repositoryRepo.findById(repoId).<ResponseEntity<?>>map(repo -> {
            List<ApiDtos.UploadFileDto> files = (req != null && req.files() != null) ? req.files() : List.of();
            if (files.isEmpty()) {
                // no-op reindex: rebuild chunks from stored files
                List<ApiDtos.UploadFileDto> stored = repoFileRepo.findByRepoIdOrderByPathAsc(repoId).stream()
                        .map(f -> new ApiDtos.UploadFileDto(f.getPath(), f.getContent())).toList();
                ApiDtos.ReindexDiffDto diff = indexingService.reindex(repoId, stored, req != null && Boolean.TRUE.equals(req.computeEmbeddings()));
                Map<String, Object> out = new LinkedHashMap<>();
                out.put("summary", withDiff(indexingService.toSummary(repo), diff));
                return ResponseEntity.ok(out);
            }
            statusService.update(repoId, "running", 2, "queued", "Reindex queued...");
            indexingService.indexAsync(repoId, files, req != null && Boolean.TRUE.equals(req.computeEmbeddings()));
            return ResponseEntity.accepted().body(Map.of("summary", indexingService.toSummary(repo), "status", statusService.get(repoId)));
        }).orElseGet(() -> ResponseEntity.status(404).body(new ApiDtos.ErrorResponse("Repository not found")));
    }

    @GetMapping(value = "/repos/{repoId}/index/status", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter indexStatus(@PathVariable String repoId) {
        return statusService.subscribe(repoId);
    }

    @DeleteMapping("/repos/{repoId}")
    public ResponseEntity<?> delete(@PathVariable String repoId) {
        if (!repositoryRepo.existsById(repoId)) return ResponseEntity.status(404).body(new ApiDtos.ErrorResponse("Repository not found"));
        indexingService.deleteRepo(repoId);
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @DeleteMapping("/repos/{repoId}/file")
    public ResponseEntity<?> deleteFile(@PathVariable String repoId, @RequestParam String path) {
        if (!indexingService.deleteFile(repoId, path)) {
            return ResponseEntity.status(404).body(new ApiDtos.ErrorResponse("File not found"));
        }
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @DeleteMapping("/repos/{repoId}/messages")
    public ResponseEntity<?> clearMessages(@PathVariable String repoId) {
        if (!repositoryRepo.existsById(repoId)) return ResponseEntity.status(404).body(new ApiDtos.ErrorResponse("Repository not found"));
        indexingService.clearMessages(repoId);
        return ResponseEntity.ok(Map.of("ok", true));
    }

    @PostMapping("/repos/{repoId}/search")
    public ResponseEntity<?> search(@PathVariable String repoId, @RequestBody ApiDtos.SearchRequest req) {
        if (!repositoryRepo.existsById(repoId)) return ResponseEntity.status(404).body(new ApiDtos.ErrorResponse("Repository not found"));
        return ResponseEntity.ok(retrievalService.search(repoId, req.query(), req.options(), req.symbolKind(), req.file()));
    }

    @PostMapping("/repos/{repoId}/retrieve")
    public ResponseEntity<?> retrieve(@PathVariable String repoId, @RequestBody ApiDtos.SearchRequest req) {
        if (!repositoryRepo.existsById(repoId)) return ResponseEntity.status(404).body(new ApiDtos.ErrorResponse("Repository not found"));
        ApiDtos.SearchResponse hybrid = retrievalService.search(repoId, req.query(), req.options(), req.symbolKind(), req.file());
        // For lexical-only comparison, force vectorWeight 0.
        ApiDtos.QueryOptionsDto lexicalOpts = new ApiDtos.QueryOptionsDto(req.options() != null ? req.options().topK() : null, 0.0, true, false, req.options() != null ? req.options().multiQuery() : true);
        ApiDtos.SearchResponse lexical = retrievalService.search(repoId, req.query(), lexicalOpts, req.symbolKind(), req.file());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("query", req.query());
        out.put("lexicalOnly", lexical.results());
        out.put("vectorOnly", List.of());
        out.put("hybrid", hybrid.results());
        out.put("hasVectors", false);
        out.put("latencyMs", hybrid.latencyMs());
        out.put("diagnostics", hybrid.diagnostics());
        return ResponseEntity.ok(out);
    }

    @GetMapping("/repos/{repoId}/insights")
    public ResponseEntity<?> insights(@PathVariable String repoId) {
        if (!repositoryRepo.existsById(repoId)) return ResponseEntity.status(404).body(new ApiDtos.ErrorResponse("Repository not found"));
        List<CodeChunkEntity> chunks = codeChunkRepo.findByRepoId(repoId);
        List<ApiDtos.InsightPromptDto> prompts = new ArrayList<>();
        chunks.stream().filter(c -> "function".equals(c.getSymbolKind()) || "method".equals(c.getSymbolKind())).findFirst().ifPresent(c ->
                prompts.add(new ApiDtos.InsightPromptDto(
                        "How does " + c.getSymbolName() + "() work and what does it depend on?",
                        "High-signal symbol from indexed graph", "symbol",
                        new ApiDtos.QueryFocusScopeDto(c.getFilePath(), c.getSymbolName(), c.getSymbolName()))));
        prompts.add(new ApiDtos.InsightPromptDto("Summarize the architecture and main runtime flow.", "Repository overview", "architecture", null));
        prompts.add(new ApiDtos.InsightPromptDto("Which files are security-sensitive or config-heavy?", "Risk-oriented prompt", "security", null));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("repoId", repoId);
        out.put("generatedAt", Instant.now().toString());
        out.put("entryPoints", chunks.stream().filter(c -> c.getFilePath().contains("route") || c.getFilePath().contains("controller")).map(CodeChunkEntity::getFilePath).distinct().limit(5).toList());
        out.put("busFactorFiles", List.of());
        out.put("securityFindings", 0);
        out.put("prompts", prompts);
        return ResponseEntity.ok(out);
    }

    @GetMapping("/repos/{repoId}/contributors")
    public ResponseEntity<?> contributors(@PathVariable String repoId) {
        if (!repositoryRepo.existsById(repoId)) return ResponseEntity.status(404).body(new ApiDtos.ErrorResponse("Repository not found"));
        return ResponseEntity.ok(Map.of("repoId", repoId, "contributors", List.of(), "fileOwnership", List.of(), "status", "not_configured",
                "message", "Connect GitHub telemetry in the Spring backend (GitHubService) to populate contributor ownership."));
    }

    @GetMapping("/repos/{repoId}/security")
    public ResponseEntity<?> security(@PathVariable String repoId) {
        if (!repositoryRepo.existsById(repoId)) return ResponseEntity.status(404).body(new ApiDtos.ErrorResponse("Repository not found"));
        return ResponseEntity.ok(Map.of("repoId", repoId, "findings", List.of(), "summary", Map.of("critical", 0, "high", 0, "medium", 0, "low", 0),
                "status", "not_configured", "message", "Security scanning pipeline (OSV + secret rules) is scaffolded for the Spring backend."));
    }

    @GetMapping("/repos/{repoId}/graph")
    public ResponseEntity<?> graph(@PathVariable String repoId) {
        if (!repositoryRepo.existsById(repoId)) return ResponseEntity.status(404).body(new ApiDtos.ErrorResponse("Repository not found"));
        List<RepoFileEntity> files = repoFileRepo.findByRepoIdOrderByPathAsc(repoId);
        List<CodeChunkEntity> chunks = codeChunkRepo.findByRepoId(repoId);
        // Minimal graph so the frontend renders.
        List<Map<String, Object>> nodes = new ArrayList<>();
        List<Map<String, Object>> edges = new ArrayList<>();
        nodes.add(Map.of("id", "repo:" + repoId, "label", repoId, "kind", "repo", "role", "module", "lineCount", 0, "chunkCount", chunks.size(), "busFactorOne", false, "contributorCount", 0, "securityCount", 0, "inCount", 0, "outCount", files.size()));
        for (RepoFileEntity f : files) {
            String nid = "file:" + f.getPath();
            nodes.add(new LinkedHashMap<>(Map.of("id", nid, "label", f.getPath(), "kind", "file", "path", f.getPath(), "parentId", "repo:" + repoId,
                    "role", roleFor(f.getPath()), "language", f.getLanguage(), "lineCount", f.getLineCount(),
                    "chunkCount", (int) chunks.stream().filter(c -> c.getFilePath().equals(f.getPath())).count(),
                    "busFactorOne", false, "contributorCount", 0, "securityCount", 0, "inCount", 1, "outCount", 0)));
            edges.add(Map.of("id", "e:repo:" + f.getPath(), "source", "repo:" + repoId, "target", nid, "kind", "contains"));
        }
        return ResponseEntity.ok(Map.of("repoId", repoId, "repoName", repoId, "nodes", nodes, "edges", edges,
                "entryPoints", List.of(), "stats", Map.of("folderCount", 0, "fileCount", files.size(), "symbolCount", chunks.size(), "packageCount", 0, "importEdgeCount", 0, "securityFlaggedFiles", 0, "busFactorOneFiles", 0)));
    }

    @PostMapping("/repos/{repoId}/ask")
    public ResponseEntity<?> ask(@PathVariable String repoId, @Valid @RequestBody ApiDtos.AskRequest req) {
        if (!repositoryRepo.existsById(repoId)) return ResponseEntity.status(404).body(new ApiDtos.ErrorResponse("Repository not found"));
        ApiDtos.AskResponse resp = qaService.ask(repoId, req.question(), req.options(), req.focusScope());
        // persist messages
        saveMessage(repoId, resp.userMessage());
        saveMessage(repoId, resp.assistantMessage());
        return ResponseEntity.ok(resp);
    }

    // ---- helpers ----

    private void saveMessage(String repoId, ApiDtos.QaMessageDto dto) {
        MessageEntity m = new MessageEntity();
        m.setId(dto.id());
        m.setRepoId(repoId);
        m.setRole(dto.role());
        m.setContent(dto.content());
        m.setCreatedAt(Instant.parse(dto.createdAt()));
        m.setRetrievalMode(dto.retrievalMode());
        m.setNotFound(dto.notFound());
        m.setLatencyMs(dto.latencyMs());
        try {
            if (dto.citations() != null) m.setCitationsJson(objectMapper.writeValueAsString(dto.citations()));
            if (dto.retrieved() != null) m.setRetrievedJson(objectMapper.writeValueAsString(dto.retrieved()));
            if (dto.diagnostics() != null) m.setDiagnosticsJson(objectMapper.writeValueAsString(dto.diagnostics()));
        } catch (Exception ignored) {}
        messageRepo.save(m);
    }

    private ApiDtos.RepoFileDto toFileDto(RepoFileEntity f) {
        return new ApiDtos.RepoFileDto(f.getPath(), f.getLanguage(), f.getContent(), f.getContentHash(), f.getSizeBytes(), f.getLineCount(), f.getUpdatedAt().toString());
    }

    private ApiDtos.QaMessageDto toMessageDto(MessageEntity m) {
        return new ApiDtos.QaMessageDto(m.getId(), m.getRole(), m.getContent(), m.getCreatedAt().toString(),
                List.of(), List.of(), m.getRetrievalMode(), m.getNotFound(), m.getLatencyMs(), null, null, null);
    }

    private ApiDtos.RepoSummaryDto withDiff(ApiDtos.RepoSummaryDto s, ApiDtos.ReindexDiffDto diff) {
        return new ApiDtos.RepoSummaryDto(s.id(), s.name(), s.sourceType(), s.sourceUrl(), s.branch(), s.description(),
                s.fileCount(), s.chunkCount(), s.embeddedCount(), s.totalLines(), s.languages(), s.createdAt(), s.updatedAt(), diff, s.skippedFiles(), s.suggestedQueries());
    }

    private static String roleFor(String path) {
        String p = path.toLowerCase(Locale.ROOT);
        if (p.contains("readme") || p.endsWith(".md")) return "docs";
        if (p.contains("config") || p.endsWith(".env") || p.endsWith(".yml") || p.endsWith(".yaml")) return "config";
        if (p.contains("route") || p.contains("controller")) return "entry_point";
        if (p.contains("service")) return "service";
        return "module";
    }
}

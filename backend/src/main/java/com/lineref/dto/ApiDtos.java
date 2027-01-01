package com.lineref.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import jakarta.validation.constraints.NotBlank;
import java.util.List;
import java.util.Map;

public final class ApiDtos {
    private ApiDtos() {}

    public record RepoSummaryDto(
            String id,
            String name,
            String sourceType,
            String sourceUrl,
            String branch,
            String description,
            int fileCount,
            int chunkCount,
            int embeddedCount,
            int totalLines,
            Map<String, Integer> languages,
            String createdAt,
            String updatedAt,
            ReindexDiffDto lastDiff,
            Integer skippedFiles,
            List<String> suggestedQueries
    ) {}

    public record ReindexDiffDto(
            String timestamp,
            List<String> added,
            List<String> modified,
            List<String> removed,
            int unchangedCount,
            int chunksRebuilt,
            int embeddingsComputed,
            String embeddingError
    ) {}

    public record RepoFileDto(
            String path,
            String language,
            String content,
            String contentHash,
            long sizeBytes,
            int lineCount,
            String updatedAt
    ) {}

    public record CodeChunkDto(
            String id,
            String repoId,
            String filePath,
            String language,
            String symbolName,
            String symbolKind,
            int startLine,
            int endLine,
            String content,
            String headerContext,
            List<String> imports,
            List<String> identifiers,
            String contentHash,
            int tokenEstimate,
            boolean hasEmbedding
    ) {}

    public record RetrievedChunkDto(
            CodeChunkDto chunk,
            double bm25Score,
            double vectorScore,
            double symbolBoost,
            double rrfScore,
            int rank,
            String source,
            String expandedFrom,
            List<String> matchTerms
    ) {}

    public record CitationDto(
            String id,
            String filePath,
            int startLine,
            int endLine,
            String symbolName,
            boolean verified,
            String chunkId
    ) {}

    public record RetrievalDiagnosticsDto(
            List<String> queryTerms,
            List<String> expandedQueries,
            int resultCount,
            int fileCoverage,
            int symbolCoverage,
            double avgRrf,
            double topScore,
            String confidence
    ) {}

    public record QueryOptionsDto(
            Integer topK,
            Double vectorWeight,
            Boolean expandGraph,
            Boolean diversify,
            Boolean multiQuery
    ) {}

    public record QueryFocusScopeDto(
            String filePath,
            String symbolName,
            String nodeLabel
    ) {}

    public record AskRequest(
            @NotBlank String question,
            QueryOptionsDto options,
            QueryFocusScopeDto focusScope
    ) {}

    public record SearchRequest(
            @NotBlank String query,
            Integer topK,
            QueryOptionsDto options,
            String symbolKind,
            String file
    ) {}

    public record QaMessageDto(
            String id,
            String role,
            String content,
            String createdAt,
            List<CitationDto> citations,
            List<RetrievedChunkDto> retrieved,
            String retrievalMode,
            Boolean notFound,
            Long latencyMs,
            QueryOptionsDto queryOptions,
            QueryFocusScopeDto focusScope,
            RetrievalDiagnosticsDto diagnostics
    ) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record AskResponse(
            QaMessageDto userMessage,
            QaMessageDto assistantMessage
    ) {}

    public record SearchResponse(
            String query,
            List<RetrievedChunkDto> results,
            RetrievalDiagnosticsDto diagnostics,
            long latencyMs,
            Map<String, String> filters
    ) {}

    public record RepoDetailResponse(
            RepoSummaryDto summary,
            List<RepoFileDto> files,
            List<QaMessageDto> messages
    ) {}

    public record RepoListResponse(List<RepoSummaryDto> repos) {}

    public record ChunksResponse(List<CodeChunkDto> chunks) {}

    public record FileResponse(RepoFileDto file, List<CodeChunkDto> chunks) {}

    public record IngestRequest(
            String name,
            String sourceUrl,
            String branch,
            String description,
            List<UploadFileDto> files,
            Boolean computeEmbeddings
    ) {}

    public record UploadFileDto(String path, String content) {}

    public record IngestAcceptedResponse(String repoId, String status, String message) {}

    public record IndexStatusDto(
            String repoId,
            String status,
            int percent,
            String stage,
            String message,
            String updatedAt
    ) {}

    public record InsightPromptDto(
            String question,
            String signal,
            String category,
            QueryFocusScopeDto focusScope
    ) {}

    public record RepoInsightsDto(
            String repoId,
            String generatedAt,
            List<String> entryPoints,
            List<String> busFactorFiles,
            int securityFindings,
            List<InsightPromptDto> prompts
    ) {}

    public record ConfigResponse(boolean geminiConfigured, String model, String embeddingModel) {}

    public record ErrorResponse(String error) {}
}

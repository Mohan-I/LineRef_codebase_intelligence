package com.lineref.domain;

import jakarta.persistence.*;

@Entity
@Table(name = "code_chunks", indexes = {
        @Index(name = "idx_chunks_repo", columnList = "repoId"),
        @Index(name = "idx_chunks_repo_file", columnList = "repoId,filePath"),
        @Index(name = "idx_chunks_repo_symbol", columnList = "repoId,symbolName")
})
public class CodeChunkEntity {

    @Id
    @Column(length = 160)
    private String id;

    @Column(nullable = false, length = 80)
    private String repoId;

    @Column(nullable = false, length = 1024)
    private String filePath;

    @Column(nullable = false, length = 64)
    private String language;

    @Column(nullable = false, length = 256)
    private String symbolName;

    @Column(nullable = false, length = 32)
    private String symbolKind;

    private int startLine;
    private int endLine;

    @Lob
    @Column(nullable = false)
    private String content;

    @Column(length = 1024)
    private String headerContext;

    @Lob
    private String importsJson;

    @Lob
    private String identifiersJson;

    @Column(nullable = false, length = 64)
    private String contentHash;

    private int tokenEstimate;
    private boolean hasEmbedding;

    /**
     * Embedding stored as JSON float array for portability (H2/dev).
     * In the Postgres/pgvector profile this can be migrated to a vector column.
     */
    @Lob
    private String embeddingJson;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getRepoId() { return repoId; }
    public void setRepoId(String repoId) { this.repoId = repoId; }
    public String getFilePath() { return filePath; }
    public void setFilePath(String filePath) { this.filePath = filePath; }
    public String getLanguage() { return language; }
    public void setLanguage(String language) { this.language = language; }
    public String getSymbolName() { return symbolName; }
    public void setSymbolName(String symbolName) { this.symbolName = symbolName; }
    public String getSymbolKind() { return symbolKind; }
    public void setSymbolKind(String symbolKind) { this.symbolKind = symbolKind; }
    public int getStartLine() { return startLine; }
    public void setStartLine(int startLine) { this.startLine = startLine; }
    public int getEndLine() { return endLine; }
    public void setEndLine(int endLine) { this.endLine = endLine; }
    public String getContent() { return content; }
    public void setContent(String content) { this.content = content; }
    public String getHeaderContext() { return headerContext; }
    public void setHeaderContext(String headerContext) { this.headerContext = headerContext; }
    public String getImportsJson() { return importsJson; }
    public void setImportsJson(String importsJson) { this.importsJson = importsJson; }
    public String getIdentifiersJson() { return identifiersJson; }
    public void setIdentifiersJson(String identifiersJson) { this.identifiersJson = identifiersJson; }
    public String getContentHash() { return contentHash; }
    public void setContentHash(String contentHash) { this.contentHash = contentHash; }
    public int getTokenEstimate() { return tokenEstimate; }
    public void setTokenEstimate(int tokenEstimate) { this.tokenEstimate = tokenEstimate; }
    public boolean isHasEmbedding() { return hasEmbedding; }
    public void setHasEmbedding(boolean hasEmbedding) { this.hasEmbedding = hasEmbedding; }
    public String getEmbeddingJson() { return embeddingJson; }
    public void setEmbeddingJson(String embeddingJson) { this.embeddingJson = embeddingJson; }
}

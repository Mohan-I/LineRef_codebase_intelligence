package com.lineref.domain;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "repo_files", indexes = {
        @Index(name = "idx_repo_files_repo", columnList = "repoId"),
        @Index(name = "idx_repo_files_repo_path", columnList = "repoId,path", unique = true)
})
public class RepoFileEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 80)
    private String repoId;

    @Column(nullable = false, length = 1024)
    private String path;

    @Column(nullable = false, length = 64)
    private String language;

    @Lob
    @Column(nullable = false)
    private String content;

    @Column(nullable = false, length = 64)
    private String contentHash;

    private long sizeBytes;
    private int lineCount;

    @Column(nullable = false)
    private Instant updatedAt;

    public Long getId() { return id; }
    public String getRepoId() { return repoId; }
    public void setRepoId(String repoId) { this.repoId = repoId; }
    public String getPath() { return path; }
    public void setPath(String path) { this.path = path; }
    public String getLanguage() { return language; }
    public void setLanguage(String language) { this.language = language; }
    public String getContent() { return content; }
    public void setContent(String content) { this.content = content; }
    public String getContentHash() { return contentHash; }
    public void setContentHash(String contentHash) { this.contentHash = contentHash; }
    public long getSizeBytes() { return sizeBytes; }
    public void setSizeBytes(long sizeBytes) { this.sizeBytes = sizeBytes; }
    public int getLineCount() { return lineCount; }
    public void setLineCount(int lineCount) { this.lineCount = lineCount; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}

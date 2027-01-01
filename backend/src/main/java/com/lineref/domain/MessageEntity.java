package com.lineref.domain;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "qa_messages", indexes = @Index(name = "idx_messages_repo", columnList = "repoId,createdAt"))
public class MessageEntity {

    @Id
    @Column(length = 80)
    private String id;

    @Column(nullable = false, length = 80)
    private String repoId;

    @Column(nullable = false, length = 16)
    private String role; // user | assistant

    @Lob
    @Column(nullable = false)
    private String content;

    @Column(nullable = false)
    private Instant createdAt;

    @Lob
    private String citationsJson;

    @Lob
    private String retrievedJson;

    @Lob
    private String diagnosticsJson;

    private String retrievalMode;
    private Boolean notFound;
    private Long latencyMs;

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getRepoId() { return repoId; }
    public void setRepoId(String repoId) { this.repoId = repoId; }
    public String getRole() { return role; }
    public void setRole(String role) { this.role = role; }
    public String getContent() { return content; }
    public void setContent(String content) { this.content = content; }
    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
    public String getCitationsJson() { return citationsJson; }
    public void setCitationsJson(String citationsJson) { this.citationsJson = citationsJson; }
    public String getRetrievedJson() { return retrievedJson; }
    public void setRetrievedJson(String retrievedJson) { this.retrievedJson = retrievedJson; }
    public String getDiagnosticsJson() { return diagnosticsJson; }
    public void setDiagnosticsJson(String diagnosticsJson) { this.diagnosticsJson = diagnosticsJson; }
    public String getRetrievalMode() { return retrievalMode; }
    public void setRetrievalMode(String retrievalMode) { this.retrievalMode = retrievalMode; }
    public Boolean getNotFound() { return notFound; }
    public void setNotFound(Boolean notFound) { this.notFound = notFound; }
    public Long getLatencyMs() { return latencyMs; }
    public void setLatencyMs(Long latencyMs) { this.latencyMs = latencyMs; }
}

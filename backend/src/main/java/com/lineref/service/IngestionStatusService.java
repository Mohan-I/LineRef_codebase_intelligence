package com.lineref.service;

import com.lineref.dto.ApiDtos.IndexStatusDto;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

@Service
public class IngestionStatusService {
    private final Map<String, IndexStatusDto> statuses = new ConcurrentHashMap<>();
    private final Map<String, CopyOnWriteArrayList<SseEmitter>> emitters = new ConcurrentHashMap<>();

    public void update(String repoId, String status, int percent, String stage, String message) {
        IndexStatusDto dto = new IndexStatusDto(repoId, status, percent, stage, message, Instant.now().toString());
        statuses.put(repoId, dto);
        for (SseEmitter emitter : emitters.getOrDefault(repoId, new CopyOnWriteArrayList<>())) {
            try {
                emitter.send(SseEmitter.event().name("status").data(dto));
                if ("completed".equals(status) || "failed".equals(status)) {
                    emitter.complete();
                }
            } catch (IOException e) {
                emitter.completeWithError(e);
            }
        }
        if ("completed".equals(status) || "failed".equals(status)) {
            emitters.remove(repoId);
        }
    }

    public IndexStatusDto get(String repoId) {
        return statuses.getOrDefault(repoId,
                new IndexStatusDto(repoId, "idle", 0, "idle", "No indexing job running.", Instant.now().toString()));
    }

    public SseEmitter subscribe(String repoId) {
        SseEmitter emitter = new SseEmitter(0L);
        emitters.computeIfAbsent(repoId, k -> new CopyOnWriteArrayList<>()).add(emitter);
        emitter.onCompletion(() -> emitters.getOrDefault(repoId, new CopyOnWriteArrayList<>()).remove(emitter));
        emitter.onTimeout(() -> emitters.getOrDefault(repoId, new CopyOnWriteArrayList<>()).remove(emitter));
        try {
            emitter.send(SseEmitter.event().name("status").data(get(repoId)));
        } catch (IOException ignored) {
            // client may disconnect immediately
        }
        return emitter;
    }
}

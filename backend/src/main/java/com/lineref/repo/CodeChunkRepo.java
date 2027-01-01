package com.lineref.repo;

import com.lineref.domain.CodeChunkEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import java.util.List;

public interface CodeChunkRepo extends JpaRepository<CodeChunkEntity, String> {
    List<CodeChunkEntity> findByRepoId(String repoId);
    List<CodeChunkEntity> findByRepoIdAndFilePathOrderByStartLineAsc(String repoId, String filePath);
    void deleteByRepoId(String repoId);
    long countByRepoId(String repoId);

    @Query("select count(c) from CodeChunkEntity c where c.repoId = :repoId and c.hasEmbedding = true")
    long countEmbeddedByRepoId(String repoId);

    @Query("select coalesce(sum(c.endLine - c.startLine + 1), 0) from CodeChunkEntity c where c.repoId = :repoId")
    long sumLinesByRepoId(String repoId);
}

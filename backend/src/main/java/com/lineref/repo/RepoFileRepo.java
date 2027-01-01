package com.lineref.repo;

import com.lineref.domain.RepoFileEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
import java.util.Optional;

public interface RepoFileRepo extends JpaRepository<RepoFileEntity, Long> {
    List<RepoFileEntity> findByRepoIdOrderByPathAsc(String repoId);
    Optional<RepoFileEntity> findByRepoIdAndPath(String repoId, String path);
    void deleteByRepoId(String repoId);
    long countByRepoId(String repoId);
}

package com.lineref.repo;

import com.lineref.domain.RepositoryEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface RepositoryRepo extends JpaRepository<RepositoryEntity, String> {
    List<RepositoryEntity> findAllByOrderByUpdatedAtDesc();
}

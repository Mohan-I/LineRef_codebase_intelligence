package com.lineref.repo;

import com.lineref.domain.MessageEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface MessageRepo extends JpaRepository<MessageEntity, String> {
    List<MessageEntity> findByRepoIdOrderByCreatedAtAsc(String repoId);
    void deleteByRepoId(String repoId);
}

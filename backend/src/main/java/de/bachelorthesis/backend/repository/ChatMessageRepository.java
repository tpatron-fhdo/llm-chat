package de.bachelorthesis.backend.repository;

import de.bachelorthesis.backend.model.ChatMessage;
import de.bachelorthesis.backend.model.Role;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ChatMessageRepository extends JpaRepository<ChatMessage, UUID> {

    List<ChatMessage> findByConversationIdOrderBySeqAsc(UUID conversationId);

    List<ChatMessage> findByConversationIdOrderBySeqDesc(UUID conversationId, Pageable pageable);

    Optional<ChatMessage> findFirstByConversationIdOrderBySeqDesc(UUID conversationId);

    Optional<ChatMessage> findFirstByConversationIdAndRoleOrderBySeqAsc(UUID conversationId, Role role);

    long countByConversationId(UUID conversationId);
}

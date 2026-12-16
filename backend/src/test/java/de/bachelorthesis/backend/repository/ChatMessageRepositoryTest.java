package de.bachelorthesis.backend.repository;

import de.bachelorthesis.backend.model.ChatMessage;
import de.bachelorthesis.backend.model.Conversation;
import de.bachelorthesis.backend.model.MessageStatus;
import de.bachelorthesis.backend.model.Role;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.jdbc.AutoConfigureTestDatabase;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.boot.test.autoconfigure.orm.jpa.TestEntityManager;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.data.domain.PageRequest;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;

/** Läuft gegen ein echtes PostgreSQL (Docker erforderlich) und prüft damit auch die Flyway-Migration. */
@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Testcontainers
class ChatMessageRepositoryTest {

    @Container
    @ServiceConnection
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");

    @Autowired
    ConversationRepository conversations;
    @Autowired
    ChatMessageRepository messages;
    @Autowired
    TestEntityManager em;

    private UUID conversationWithThreeMessages() {
        Conversation c = conversations.save(new Conversation("Test"));
        UUID id = c.getId();
        messages.save(new ChatMessage(id, Role.USER, "eins", MessageStatus.COMPLETE));
        messages.save(new ChatMessage(id, Role.ASSISTANT, "zwei", MessageStatus.COMPLETE));
        messages.save(new ChatMessage(id, Role.USER, "drei", MessageStatus.COMPLETE));
        em.flush();
        em.clear();
        return id;
    }

    @Test
    void returnsMessagesInInsertionOrder() {
        UUID id = conversationWithThreeMessages();

        List<String> texts = messages.findByConversationIdOrderBySeqAsc(id).stream().map(ChatMessage::getContent).toList();

        assertEquals(List.of("eins", "zwei", "drei"), texts);
    }

    @Test
    void returnsNewestMessagesFirstWhenPaged() {
        UUID id = conversationWithThreeMessages();

        List<String> texts = messages.findByConversationIdOrderBySeqDesc(id, PageRequest.of(0, 2)).stream()
                .map(ChatMessage::getContent).toList();

        assertEquals(List.of("drei", "zwei"), texts);
    }

    @Test
    void deletingConversationRemovesItsMessages() {
        UUID id = conversationWithThreeMessages();

        conversations.deleteById(id);
        em.flush();
        em.clear();

        assertEquals(0, messages.countByConversationId(id));
    }
}

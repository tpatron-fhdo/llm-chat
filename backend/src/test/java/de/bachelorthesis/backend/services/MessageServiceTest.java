package de.bachelorthesis.backend.services;

import de.bachelorthesis.backend.config.ChatProperties;
import de.bachelorthesis.backend.exception.PromptTooLongException;
import de.bachelorthesis.backend.model.ChatMessage;
import de.bachelorthesis.backend.model.MessageStatus;
import de.bachelorthesis.backend.model.Role;
import de.bachelorthesis.backend.repository.ChatMessageRepository;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.Pageable;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class MessageServiceTest {

    private final UUID cid = UUID.randomUUID();
    private final ChatMessageRepository repo = mock(ChatMessageRepository.class);
    private final ConversationService conversations = mock(ConversationService.class);

    /** Budget: 1000 - 100 - 1 (System-Prompt "x") = 899 Tokens, also rund 2.700 Zeichen. */
    private MessageService service() {
        return new MessageService(repo, conversations, new ChatProperties("x", 20, 1000, 100));
    }

    private ChatMessage msg(Role role, int chars) {
        return new ChatMessage(cid, role, "a".repeat(chars), MessageStatus.COMPLETE);
    }

    @Test
    void keepsAllMessagesThatFitAndReturnsThemChronologically() {
        ChatMessage newest = msg(Role.USER, 300);
        ChatMessage middle = msg(Role.ASSISTANT, 300);
        ChatMessage oldest = msg(Role.USER, 300);
        when(repo.findByConversationIdOrderBySeqDesc(eq(cid), any(Pageable.class)))
                .thenReturn(List.of(newest, middle, oldest)); // neu -> alt, wie vom Repository geliefert

        List<ChatMessage> result = service().contextWindow(cid);

        assertEquals(List.of(oldest, middle, newest), result);
    }

    @Test
    void dropsOldestMessagesWhenBudgetIsExceeded() {
        ChatMessage newest = msg(Role.USER, 1500);   // 500 Tokens
        ChatMessage middle = msg(Role.ASSISTANT, 900); // 300 Tokens -> 800, passt noch
        ChatMessage oldest = msg(Role.USER, 600);    // 200 Tokens -> 1000, passt nicht mehr
        when(repo.findByConversationIdOrderBySeqDesc(eq(cid), any(Pageable.class)))
                .thenReturn(List.of(newest, middle, oldest));

        List<ChatMessage> result = service().contextWindow(cid);

        assertEquals(List.of(middle, newest), result);
    }

    @Test
    void throwsWhenNewestMessageAloneExceedsBudget() {
        when(repo.findByConversationIdOrderBySeqDesc(eq(cid), any(Pageable.class)))
                .thenReturn(List.of(msg(Role.USER, 5000)));

        assertThrows(PromptTooLongException.class, () -> service().contextWindow(cid));
    }
}

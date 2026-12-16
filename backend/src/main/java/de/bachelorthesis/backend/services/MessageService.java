package de.bachelorthesis.backend.services;

import de.bachelorthesis.backend.config.ChatProperties;
import de.bachelorthesis.backend.exception.NotFoundException;
import de.bachelorthesis.backend.exception.PromptTooLongException;
import de.bachelorthesis.backend.model.ChatMessage;
import de.bachelorthesis.backend.model.Conversation;
import de.bachelorthesis.backend.model.MessageStatus;
import de.bachelorthesis.backend.model.Role;
import de.bachelorthesis.backend.repository.ChatMessageRepository;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Alle Datenbankzugriffe rund um Nachrichten, jeweils in kurzen Transaktionen.
 * Ein eigener Bean, damit der Transaktions-Proxy auch beim Aufruf aus dem ChatService greift.
 */
@Service
public class MessageService {

    private final ChatMessageRepository messages;
    private final ConversationService conversations;
    private final ChatProperties props;

    public MessageService(ChatMessageRepository messages, ConversationService conversations, ChatProperties props) {
        this.messages = messages;
        this.conversations = conversations;
        this.props = props;
    }

    @Transactional
    public ChatMessage saveUser(UUID conversationId, String text) {
        Conversation c = conversations.require(conversationId);
        ChatMessage saved = messages.save(new ChatMessage(conversationId, Role.USER, text, MessageStatus.COMPLETE));
        c.touch();
        return saved;
    }

    @Transactional
    public ChatMessage saveAssistant(UUID conversationId, String text, MessageStatus status) {
        Conversation c = conversations.require(conversationId);
        ChatMessage saved = messages.save(new ChatMessage(conversationId, Role.ASSISTANT, text, status));
        c.touch();
        return saved;
    }

    @Transactional(readOnly = true)
    public List<ChatMessage> history(UUID conversationId) {
        conversations.require(conversationId);
        return messages.findByConversationIdOrderBySeqAsc(conversationId);
    }

    /**
     * Die letzten Nachrichten, die in das Token-Budget passen (neueste immer enthalten), chronologisch sortiert.
     * Budget = Kontextfenster - Reserve für die Antwort - System-Prompt.
     */
    @Transactional(readOnly = true)
    public List<ChatMessage> contextWindow(UUID conversationId) {
        int budget = props.numCtx() - props.contextReserveTokens() - TokenEstimator.estimate(props.systemPrompt());
        List<ChatMessage> recent = messages.findByConversationIdOrderBySeqDesc(
                conversationId, PageRequest.of(0, props.maxHistoryMessages()));

        Deque<ChatMessage> selected = new ArrayDeque<>();
        int used = 0;
        for (ChatMessage m : recent) { // neu -> alt
            int tokens = TokenEstimator.estimate(m.getContent());
            if (selected.isEmpty() && tokens > budget) {
                throw new PromptTooLongException();
            }
            if (!selected.isEmpty() && used + tokens > budget) {
                break;
            }
            selected.addFirst(m);
            used += tokens;
        }
        return List.copyOf(selected);
    }

    /**
     * Bereitet "Neu generieren" bzw. "Erneut versuchen" vor: Ist die letzte Nachricht eine Antwort, wird sie gelöscht.
     * Ist sie eine Nutzernachricht (z. B. nach einem Fehler), bleibt alles, wie es ist.
     */
    @Transactional
    public void prepareRegenerate(UUID conversationId) {
        conversations.require(conversationId);
        ChatMessage last = messages.findFirstByConversationIdOrderBySeqDesc(conversationId)
                .orElseThrow(() -> new NotFoundException("Es gibt keine Nachricht, die neu beantwortet werden kann."));
        if (last.getRole() == Role.ASSISTANT) {
            messages.delete(last);
        }
    }

    @Transactional(readOnly = true)
    public boolean isFirstExchange(UUID conversationId) {
        return messages.countByConversationId(conversationId) == 2;
    }

    @Transactional(readOnly = true)
    public Optional<String> firstUserText(UUID conversationId) {
        return messages.findFirstByConversationIdAndRoleOrderBySeqAsc(conversationId, Role.USER)
                .map(ChatMessage::getContent);
    }
}

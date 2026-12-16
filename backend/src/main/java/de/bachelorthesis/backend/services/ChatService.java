package de.bachelorthesis.backend.services;

import de.bachelorthesis.backend.config.ChatProperties;
import de.bachelorthesis.backend.dto.Delta;
import de.bachelorthesis.backend.dto.Done;
import de.bachelorthesis.backend.dto.MessageDto;
import de.bachelorthesis.backend.dto.StreamError;
import de.bachelorthesis.backend.exception.ModelUnavailableException;
import de.bachelorthesis.backend.model.ChatMessage;
import de.bachelorthesis.backend.model.MessageStatus;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.messages.Message;
import org.springframework.ai.chat.messages.SystemMessage;
import org.springframework.ai.chat.messages.UserMessage;
import org.springframework.http.codec.ServerSentEvent;
import org.springframework.stereotype.Service;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Kernlogik der Konversationen: Verlauf laden, Modell aufrufen (am Stück oder als Stream), Antwort speichern.
 * Während des Modellaufrufs ist keine Datenbanktransaktion offen.
 */
@Service
public class ChatService {

    private static final Logger log = LoggerFactory.getLogger(ChatService.class);

    private final ChatClient chatClient;
    private final MessageService messages;
    private final ConversationService conversations;
    private final GenerationRegistry registry;
    private final ChatProperties props;

    public ChatService(ChatClient.Builder builder, MessageService messages, ConversationService conversations,
                       GenerationRegistry registry, ChatProperties props) {
        this.chatClient = builder.build();
        this.messages = messages;
        this.conversations = conversations;
        this.registry = registry;
        this.props = props;
    }

    /** Antwort am Stück (optionaler Endpunkt). */
    public MessageDto send(UUID conversationId, String text) {
        registry.acquire(conversationId);
        try {
            messages.saveUser(conversationId, text);
            List<Message> context = toSpringAi(messages.contextWindow(conversationId));
            String answer;
            try {
                answer = chatClient.prompt()
                        .system(props.systemPrompt())
                        .messages(context)
                        .call()
                        .content();
            } catch (RuntimeException e) {
                log.error("Modellaufruf fehlgeschlagen", e);
                throw new ModelUnavailableException(e);
            }
            return MessageDto.from(finish(conversationId, answer == null ? "" : answer));
        } finally {
            registry.release(conversationId);
        }
    }

    /** Neue Nutzernachricht speichern und die Antwort als Server-Sent Events streamen. */
    public Flux<ServerSentEvent<Object>> stream(UUID conversationId, String text) {
        registry.acquire(conversationId); // wirft 409, bevor der Stream beginnt
        try {
            messages.saveUser(conversationId, text);
            return generate(conversationId);
        } catch (RuntimeException e) {
            registry.release(conversationId);
            throw e;
        }
    }

    /** Letzte Antwort verwerfen (falls vorhanden) und neu erzeugen; dient auch als "Erneut versuchen". */
    public Flux<ServerSentEvent<Object>> regenerate(UUID conversationId) {
        registry.acquire(conversationId);
        try {
            messages.prepareRegenerate(conversationId);
            return generate(conversationId);
        } catch (RuntimeException e) {
            registry.release(conversationId);
            throw e;
        }
    }

    private Flux<ServerSentEvent<Object>> generate(UUID conversationId) {
        List<Message> context = toSpringAi(messages.contextWindow(conversationId)); // kann PromptTooLong werfen
        StringBuilder accumulated = new StringBuilder();
        AtomicBoolean finished = new AtomicBoolean(false);

        return chatClient.prompt()
                .system(props.systemPrompt())
                .messages(context)
                .stream()
                .content()
                .doOnNext(accumulated::append)
                .map(chunk -> sse("delta", new Delta(chunk)))
                .concatWith(Mono.fromCallable(() -> {
                    finished.set(true);
                    ChatMessage saved = finish(conversationId, accumulated.toString());
                    return sse("done", new Done(saved.getId()));
                }).subscribeOn(Schedulers.boundedElastic()))
                .onErrorResume(error -> {
                    finished.set(true);
                    log.error("Fehler bei der Antworterzeugung", error);
                    return Flux.just(sse("error", new StreamError("MODEL_ERROR", "Die Antwort konnte nicht erzeugt werden.")));
                })
                .doOnCancel(() -> { // Nutzer hat gestoppt: Teilantwort behalten
                    if (!finished.get() && accumulated.length() > 0) {
                        messages.saveAssistant(conversationId, accumulated.toString(), MessageStatus.ABORTED);
                    }
                })
                .doFinally(signal -> registry.release(conversationId));
    }

    private ChatMessage finish(UUID conversationId, String answer) {
        ChatMessage saved = messages.saveAssistant(conversationId, answer, MessageStatus.COMPLETE);
        if (messages.isFirstExchange(conversationId)) {
            messages.firstUserText(conversationId)
                    .ifPresent(text -> conversations.setTitleIfDefault(conversationId, text));
        }
        return saved;
    }

    static List<Message> toSpringAi(List<ChatMessage> history) {
        return history.stream().<Message>map(m -> switch (m.getRole()) {
            case USER -> new UserMessage(m.getContent());
            case ASSISTANT -> new AssistantMessage(m.getContent());
            case SYSTEM -> new SystemMessage(m.getContent());
        }).toList();
    }

    private static ServerSentEvent<Object> sse(String event, Object data) {
        return ServerSentEvent.<Object>builder(data).event(event).build();
    }
}

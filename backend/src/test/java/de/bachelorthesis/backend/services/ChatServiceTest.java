package de.bachelorthesis.backend.services;

import de.bachelorthesis.backend.config.ChatProperties;
import de.bachelorthesis.backend.dto.Delta;
import de.bachelorthesis.backend.exception.ConversationBusyException;
import de.bachelorthesis.backend.model.ChatMessage;
import de.bachelorthesis.backend.model.MessageStatus;
import de.bachelorthesis.backend.model.Role;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.http.codec.ServerSentEvent;
import reactor.core.publisher.Flux;
import reactor.test.StepVerifier;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.RETURNS_DEEP_STUBS;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ChatServiceTest {

    private final UUID cid = UUID.randomUUID();
    private final MessageService messages = mock(MessageService.class);
    private final ConversationService conversations = mock(ConversationService.class);
    private final GenerationRegistry registry = new GenerationRegistry();
    private ChatClient chatClient;
    private ChatService service;

    @BeforeEach
    void setUp() {
        chatClient = mock(ChatClient.class, RETURNS_DEEP_STUBS);
        ChatClient.Builder builder = mock(ChatClient.Builder.class);
        when(builder.build()).thenReturn(chatClient);
        service = new ChatService(builder, messages, conversations, registry, new ChatProperties("sys", 20, 8192, 1024));

        ChatMessage question = new ChatMessage(cid, Role.USER, "Hallo", MessageStatus.COMPLETE);
        when(messages.contextWindow(cid)).thenReturn(List.of(question));
        when(messages.saveAssistant(eq(cid), anyString(), eq(MessageStatus.COMPLETE)))
                .thenReturn(new ChatMessage(cid, Role.ASSISTANT, "Hallo Welt", MessageStatus.COMPLETE));
    }

    private void modelStreams(String... chunks) {
        when(chatClient.prompt().system(anyString()).messages(anyList()).stream().content())
                .thenReturn(Flux.just(chunks));
    }

    @Test
    void streamsDeltasKeepingWhitespaceThenDoneAndStoresAnswer() {
        modelStreams("Hallo", " Welt");

        StepVerifier.create(service.stream(cid, "Hallo"))
                .assertNext(e -> assertDelta(e, "Hallo"))
                .assertNext(e -> assertDelta(e, " Welt"))
                .assertNext(e -> assertEquals("done", e.event()))
                .verifyComplete();

        verify(messages).saveUser(cid, "Hallo");
        verify(messages).saveAssistant(cid, "Hallo Welt", MessageStatus.COMPLETE);
    }

    @Test
    void releasesTheConversationLockAfterTheStream() {
        modelStreams("Hi");

        StepVerifier.create(service.stream(cid, "Hallo")).expectNextCount(2).verifyComplete();

        registry.acquire(cid); // würde bei vergessenem release() eine ConversationBusyException werfen
    }

    @Test
    void rejectsSecondRequestWhileAnswerIsRunning() {
        registry.acquire(cid);

        assertThrows(ConversationBusyException.class, () -> service.stream(cid, "Noch eine Frage"));
    }

    @Test
    void emitsErrorEventWhenModelFails() {
        when(chatClient.prompt().system(anyString()).messages(anyList()).stream().content())
                .thenReturn(Flux.error(new IllegalStateException("Ollama nicht erreichbar")));

        StepVerifier.create(service.stream(cid, "Hallo"))
                .assertNext(e -> assertEquals("error", e.event()))
                .verifyComplete();
    }

    private static void assertDelta(ServerSentEvent<Object> event, String expectedText) {
        assertEquals("delta", event.event());
        Delta delta = assertInstanceOf(Delta.class, event.data());
        assertEquals(expectedText, delta.text());
    }
}

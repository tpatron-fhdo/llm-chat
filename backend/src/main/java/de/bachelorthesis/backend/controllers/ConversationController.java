package de.bachelorthesis.backend.controllers;

import de.bachelorthesis.backend.dto.ConversationDto;
import de.bachelorthesis.backend.dto.MessageDto;
import de.bachelorthesis.backend.dto.RenameRequest;
import de.bachelorthesis.backend.dto.SendMessageRequest;
import de.bachelorthesis.backend.services.ChatService;
import de.bachelorthesis.backend.services.ConversationService;
import de.bachelorthesis.backend.services.MessageService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.codec.ServerSentEvent;
import org.springframework.web.bind.annotation.*;
import reactor.core.publisher.Flux;

import java.util.List;
import java.util.UUID;

@CrossOrigin(origins = "http://localhost:8081")
@RestController
@RequestMapping("/api/v1/conversations")
public class ConversationController {

    private final ConversationService conversations;
    private final MessageService messages;
    private final ChatService chat;

    public ConversationController(ConversationService conversations, MessageService messages, ChatService chat) {
        this.conversations = conversations;
        this.messages = messages;
        this.chat = chat;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ConversationDto create() {
        return ConversationDto.from(conversations.create());
    }

    @GetMapping
    public List<ConversationDto> list() {
        return conversations.list().stream().map(ConversationDto::from).toList();
    }

    @GetMapping("/{id}/messages")
    public List<MessageDto> messages(@PathVariable UUID id) {
        return messages.history(id).stream().map(MessageDto::from).toList();
    }

    @PatchMapping("/{id}")
    public ConversationDto rename(@PathVariable UUID id, @Valid @RequestBody RenameRequest request) {
        return ConversationDto.from(conversations.rename(id, request.title()));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable UUID id) {
        conversations.delete(id);
    }

    @PostMapping(path = "/{id}/messages/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public Flux<ServerSentEvent<Object>> stream(
            @PathVariable UUID id, @Valid @RequestBody SendMessageRequest request) {
        return chat.stream(id, request.content());
    }

    /** Letzte Antwort neu erzeugen (auch als "Erneut versuchen" nach einem Fehler), ebenfalls als SSE. */
    @PostMapping(path = "/{id}/messages/regenerate/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public Flux<ServerSentEvent<Object>> regenerate(@PathVariable UUID id) {
        return chat.regenerate(id);
    }

    /** Optional: Antwort am Stück statt als Stream (Tests, Skripte). */
    @PostMapping("/{id}/messages")
    @ResponseStatus(HttpStatus.CREATED)
    public MessageDto send(@PathVariable UUID id, @Valid @RequestBody SendMessageRequest request) {
        return chat.send(id, request.content());
    }
}

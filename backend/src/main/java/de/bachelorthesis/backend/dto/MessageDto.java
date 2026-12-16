package de.bachelorthesis.backend.dto;

import de.bachelorthesis.backend.model.ChatMessage;

import java.time.Instant;
import java.util.UUID;

public record MessageDto(UUID id, String role, String content, String status, Instant createdAt) {

    public static MessageDto from(ChatMessage m) {
        return new MessageDto(m.getId(), m.getRole().name(), m.getContent(), m.getStatus().name(), m.getCreatedAt());
    }
}

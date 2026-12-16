package de.bachelorthesis.backend.dto;

import de.bachelorthesis.backend.model.Conversation;

import java.time.Instant;
import java.util.UUID;

public record ConversationDto(UUID id, String title, Instant updatedAt) {

    public static ConversationDto from(Conversation c) {
        return new ConversationDto(c.getId(), c.getTitle(), c.getUpdatedAt());
    }
}

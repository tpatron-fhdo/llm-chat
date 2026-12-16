package de.bachelorthesis.backend.dto;

import java.util.UUID;

/** SSE-Event "done": Antwort ist vollständig und gespeichert. */
public record Done(UUID messageId) {
}

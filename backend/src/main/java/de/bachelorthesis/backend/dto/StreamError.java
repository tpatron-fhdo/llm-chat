package de.bachelorthesis.backend.dto;

/** SSE-Event "error": Fehler nach Beginn des Streams. */
public record StreamError(String code, String message) {
}

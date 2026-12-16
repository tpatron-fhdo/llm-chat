package de.bachelorthesis.backend.exception;

public class PromptTooLongException extends RuntimeException {
    public PromptTooLongException() {
        super("Die Nachricht ist für das Kontextfenster des Modells zu lang.");
    }
}

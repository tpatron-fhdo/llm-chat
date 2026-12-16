package de.bachelorthesis.backend.exception;

public class ConversationBusyException extends RuntimeException {
    public ConversationBusyException() {
        super("In dieser Konversation läuft bereits eine Antwort.");
    }
}

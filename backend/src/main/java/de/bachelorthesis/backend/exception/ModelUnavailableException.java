package de.bachelorthesis.backend.exception;

public class ModelUnavailableException extends RuntimeException {
    public ModelUnavailableException(Throwable cause) {
        super("Das Sprachmodell ist nicht erreichbar.", cause);
    }
}

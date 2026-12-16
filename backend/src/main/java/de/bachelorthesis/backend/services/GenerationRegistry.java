package de.bachelorthesis.backend.services;

import de.bachelorthesis.backend.exception.ConversationBusyException;
import org.springframework.stereotype.Component;

import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/** Sorgt dafür, dass pro Konversation höchstens eine Antwort gleichzeitig erzeugt wird (Einzelinstanz-Betrieb). */
@Component
public class GenerationRegistry {

    private final Set<UUID> active = ConcurrentHashMap.newKeySet();

    public void acquire(UUID conversationId) {
        if (!active.add(conversationId)) {
            throw new ConversationBusyException();
        }
    }

    public void release(UUID conversationId) {
        active.remove(conversationId);
    }
}

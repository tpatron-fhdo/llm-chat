package de.bachelorthesis.backend.services;

import de.bachelorthesis.backend.exception.NotFoundException;
import de.bachelorthesis.backend.model.Conversation;
import de.bachelorthesis.backend.repository.ConversationRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

@Service
public class ConversationService {

    private final ConversationRepository repository;

    public ConversationService(ConversationRepository repository) {
        this.repository = repository;
    }

    @Transactional
    public Conversation create() {
        return repository.save(new Conversation(Conversation.DEFAULT_TITLE));
    }

    @Transactional(readOnly = true)
    public List<Conversation> list() {
        return repository.findAllByOrderByUpdatedAtDesc();
    }

    @Transactional(readOnly = true)
    public Conversation require(UUID id) {
        return repository.findById(id).orElseThrow(() -> new NotFoundException("Konversation nicht gefunden."));
    }

    @Transactional
    public Conversation rename(UUID id, String title) {
        Conversation c = require(id);
        c.setTitle(shorten(title, 200));
        c.touch();
        return c;
    }

    @Transactional
    public void delete(UUID id) {
        require(id);
        repository.deleteById(id); // Nachrichten per ON DELETE CASCADE
    }

    /** Setzt den automatischen Titel nur, solange noch der Standardtitel gilt. */
    @Transactional
    public void setTitleIfDefault(UUID id, String candidate) {
        Conversation c = require(id);
        if (Conversation.DEFAULT_TITLE.equals(c.getTitle()) && candidate != null && !candidate.isBlank()) {
            c.setTitle(shorten(candidate, 60));
        }
    }

    public static String shorten(String text, int max) {
        String t = text.strip().replaceAll("\\s+", " ");
        return t.length() <= max ? t : t.substring(0, max - 1) + "…";
    }
}

package de.bachelorthesis.backend.services;

import de.bachelorthesis.backend.model.Payload;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.stereotype.Service;

/**
 * Alter, zustandsloser Ein-Prompt-Dienst. Veraltet: Das Frontend nutzt {@link ChatService} über die
 * Konversations-API. Nach der Umstellung entfernen.
 */
@Deprecated
@Service
public class PromptService {

    private final ChatClient chatClient;

    public PromptService(ChatClient.Builder builder) {
        this.chatClient = builder.build();
    }

    public Payload sendPromptToOllama(String prompt) {
        return new Payload(chatClient.prompt(prompt).call().content());
    }
}

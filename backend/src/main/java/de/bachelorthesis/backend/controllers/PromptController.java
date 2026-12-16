package de.bachelorthesis.backend.controllers;

import de.bachelorthesis.backend.model.Payload;
import de.bachelorthesis.backend.services.PromptService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Alter Endpunkt (Prompt als reiner Text, keine Folgefragen). Veraltet: ersetzt durch
 * {@link ConversationController}. Nach der Umstellung des Frontends entfernen.
 */
@Deprecated
@RestController
@RequestMapping("/api/")
public class PromptController {

    private final PromptService promptService;

    public PromptController(PromptService promptService) {
        this.promptService = promptService;
    }

    @PostMapping("/v1/prompt")
    public ResponseEntity<Payload> sendPromptToOllama(@RequestBody String prompt) {
        return ResponseEntity.ok(promptService.sendPromptToOllama(prompt));
    }
}

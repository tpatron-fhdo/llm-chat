package de.bachelorthesis.backend.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("app.chat")
public record ChatProperties(String systemPrompt, int maxHistoryMessages, int numCtx, int contextReserveTokens) {
}

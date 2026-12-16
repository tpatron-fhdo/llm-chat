package de.bachelorthesis.backend.services;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class ConversationServiceTest {

    @Test
    void shortenCollapsesWhitespaceAndKeepsShortText() {
        assertEquals("Hallo Welt", ConversationService.shorten("  Hallo \n  Welt  ", 60));
    }

    @Test
    void shortenCutsLongTextWithEllipsis() {
        String result = ConversationService.shorten("a".repeat(100), 60);
        assertEquals(60, result.length());
        assertEquals('…', result.charAt(59));
    }
}

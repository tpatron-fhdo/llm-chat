package de.bachelorthesis.backend.services;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class TokenEstimatorTest {

    @Test
    void nullAndEmptyAreZero() {
        assertEquals(0, TokenEstimator.estimate(null));
        assertEquals(0, TokenEstimator.estimate(""));
    }

    @Test
    void estimatesRoughlyOneTokenPerThreeCharacters() {
        assertEquals(1, TokenEstimator.estimate("ab"));
        assertEquals(100, TokenEstimator.estimate("x".repeat(300)));
        assertTrue(TokenEstimator.estimate("x".repeat(301)) >= 100);
    }
}

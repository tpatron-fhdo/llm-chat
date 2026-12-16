package de.bachelorthesis.backend.services;

/** Grobe, bewusst vorsichtige Token-Schätzung (Deutsch: etwa 1 Token je 3 Zeichen). */
public final class TokenEstimator {

    private TokenEstimator() {
    }

    public static int estimate(String text) {
        return text == null ? 0 : (text.length() + 2) / 3;
    }
}

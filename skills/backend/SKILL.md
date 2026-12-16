---
name: spring-llm-chat-backend
description: Umbau und Weiterentwicklung des Spring-Boot-Backends (Spring AI, Ollama) einer LLM-Chat-Anwendung, sodass Folgefragen, Chatverläufe und mehrere Konversationen wie in bekannten Chat-Interfaces funktionieren, inklusive Datenbank-Persistenz (PostgreSQL, Flyway, JPA) und Docker-Deployment von Frontend, Backend und Datenbank per Docker Compose. Verwende diesen Skill immer, wenn es um Chatverlauf, Gesprächskontext, Konversations-API, Speicherung von Nachrichten, Spring AI ChatClient, Streaming-Endpunkte, Dockerfile, docker-compose, nginx-Reverse-Proxy oder Deployment der Chat-Anwendung geht – auch bei Formulierungen wie "Folgefragen ermöglichen", "Backend zustandslos", "Chats speichern" oder "alles in Docker".
---

# Backend-Umbau: Chatverlauf, Datenbank und Docker

Dieser Skill beschreibt, wie das bestehende Backend (`de.bachelorthesis.backend`) von einem **zustandslosen Ein-Prompt-Endpunkt** zu einer **Konversations-API mit gespeichertem Verlauf** umgebaut wird und wie Frontend, Backend und Datenbank gemeinsam per **Docker** betrieben werden.

## Ausgangslage

Bestehender Code (vereinfacht):

- `PromptController`: `POST /api/v1/prompt`, Body = reiner Text-String, Antwort `Payload { content }`.
- `PromptService`: `chatClient.prompt(prompt).call().content()`; gibt den Prompt per `System.out.println` aus.
- `Payload`: Antwortobjekt mit einem Feld `content`.

Problem: Jeder Aufruf besteht nur aus **einem** Prompt. Das Modell hat kein Gedächtnis, Folgefragen funktionieren nicht, und es gibt keine gespeicherten Chats.

## Zielbild

Verhalten wie bei bekannten LLM-Chats:

- mehrere **Konversationen** anlegen, auflisten, umbenennen, löschen
- in einer Konversation **Folgefragen** stellen; das Modell sieht den bisherigen Verlauf
- **Verlauf dauerhaft gespeichert** und nach Neuladen wieder abrufbar
- automatischer **Titel** pro Konversation
- Antwort **neu generieren**
- **Streaming** der Antwort (Server-Sent Events), Wort für Wort

```
Docker (Compose):
Browser ──► nginx (Frontend, Port 80) ──/api──► Spring Boot ──► PostgreSQL
                                                     │
                                                     └─ host.docker.internal:11434
Windows-Host (außerhalb von Docker):
                                              Ollama (nativ, nutzt die GPU)
```

## Grundentscheidungen

1. **Die Datenbank ist die Quelle der Wahrheit** für Konversationen und Nachrichten. Das Backend lädt bei jeder Anfrage die letzten Nachrichten und übergibt sie dem Modell. So bleibt es zustandslos und skalierbar, und der Verlauf überlebt Neustarts.
2. **Eigene Tabellen statt nur Spring-AI-Chat-Memory.** Die Oberfläche braucht Konversationslisten, Titel, Zeitstempel und Löschen. Das leistet `ChatMemory` allein nicht. Der Verlauf wird deshalb selbst gespeichert und explizit als `List<Message>` an den `ChatClient` gegeben. (Alternative: `MessageChatMemoryAdvisor` mit `JdbcChatMemoryRepository`. Das ist kürzer, deckt aber die Oberflächenanforderungen nicht ab und hängt stärker von der Spring-AI-Version ab. Verfügbarkeit gegen die im Projekt verwendete Version prüfen.)
3. **PostgreSQL** als Datenbank, Schema-Verwaltung mit **Flyway**, Zugriff über **Spring Data JPA**. `spring.jpa.hibernate.ddl-auto=validate`, nie `update` oder `create` in Produktion.
4. **Alter Endpunkt bleibt vorübergehend erhalten** (`POST /api/v1/prompt`, als `@Deprecated` markiert), bis das Frontend umgestellt ist. Danach entfernen.
5. **Keine DB-Transaktion während des Modellaufrufs.** Modellantworten dauern Sekunden bis Minuten; sonst blockieren offene Transaktionen und Verbindungen.

## Projektstruktur

```
de.bachelorthesis.backend
├── config/        # CorsConfig, ChatClientConfig, Properties
├── controller/    # ConversationController, (alt) PromptController
├── service/       # ConversationService, MessageService, ChatService, TitleService
├── repository/    # ConversationRepository, MessageRepository
├── model/         # JPA-Entities: Conversation, Message, Role, MessageStatus
├── dto/           # Request-/Response-Records
└── exception/     # eigene Exceptions, GlobalExceptionHandler
```

Entities werden **nie** direkt als JSON ausgegeben, sondern auf DTO-Records gemappt.

## Datenbankschema (Flyway)

`src/main/resources/db/migration/V1__init.sql`:

```sql
CREATE TABLE conversation (
    id          UUID PRIMARY KEY,
    title       VARCHAR(200) NOT NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE message (
    id               UUID PRIMARY KEY,
    conversation_id  UUID        NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
    seq              BIGINT      GENERATED ALWAYS AS IDENTITY,
    role             VARCHAR(20) NOT NULL CHECK (role IN ('USER', 'ASSISTANT', 'SYSTEM')),
    content          TEXT        NOT NULL,
    status           VARCHAR(20) NOT NULL DEFAULT 'COMPLETE',
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_message_conversation_seq ON message (conversation_id, seq);
CREATE INDEX idx_conversation_updated ON conversation (updated_at DESC);
```

- `seq` sorgt für eine stabile Reihenfolge, auch bei gleichem Zeitstempel.
- Soll es später mehrere Nutzer geben, per neuer Migration `owner_id` ergänzen (`V2__owner.sql`). Bestehende Migrationen nie nachträglich ändern.

## REST-API

Basis: `/api/v1`. Der Betrieb ist Einzelnutzer (keine Anmeldung). Pfade und Felder sind der Vertrag zum Skill `angular-llm-chat-frontend`; Änderungen müssen dort nachgezogen werden.

| Methode | Pfad | Zweck |
|---|---|---|
| `POST` | `/conversations` | neue Konversation anlegen |
| `GET` | `/conversations` | Liste (id, title, updatedAt), neueste zuerst |
| `GET` | `/conversations/{id}/messages` | kompletter Verlauf |
| `PATCH` | `/conversations/{id}` | Titel ändern |
| `DELETE` | `/conversations/{id}` | Konversation samt Nachrichten löschen |
| `POST` | `/conversations/{id}/messages/stream` | **Hauptweg**: Nutzernachricht senden, Antwort als Server-Sent Events |
| `POST` | `/conversations/{id}/messages/regenerate/stream` | letzte Antwort neu erzeugen (ebenfalls SSE) |
| `POST` | `/conversations/{id}/messages` | optional: Antwort am Stück statt als Stream (für Tests und Skripte) |

DTOs als Records mit Validierung:

```java
public record SendMessageRequest(@NotBlank @Size(max = 20_000) String content) {}

public record MessageDto(UUID id, String role, String content, String status, Instant createdAt) {}

public record ConversationDto(UUID id, String title, Instant updatedAt) {}
```

Der optionale Endpunkt `POST /conversations/{id}/messages` gibt die erzeugte **Assistenten-Nachricht** als `MessageDto` zurück (Status `201 Created`). Der Stream-Endpunkt ist der Weg der Oberfläche; die Nutzernachricht kennt das Frontend bereits.

Nicht existierende Konversation → `404`, ungültige Eingabe → `400`, Modell nicht erreichbar → `502` oder `503`.

## Kernlogik: Folgefragen

Ablauf in `ChatService.sendMessage(conversationId, text)`:

1. Konversation prüfen (sonst 404).
2. Nutzernachricht speichern (eigene, kurze Transaktion).
3. Letzte *N* Nachrichten laden (inklusive der eben gespeicherten).
4. In Spring-AI-Nachrichten umwandeln, Modell aufrufen (**ohne** offene Transaktion).
5. Antwort als Assistenten-Nachricht speichern, `updated_at` der Konversation setzen.
6. Beim ersten Austausch einen Titel erzeugen.

```java
@Service
public class ChatService {

    private final ChatClient chatClient;
    private final MessageService messages;          // kapselt die Transaktionen
    private final ChatProperties props;             // systemPrompt, maxHistoryMessages

    public MessageDto sendMessage(UUID conversationId, String text) {
        messages.saveUserMessage(conversationId, text);

        List<Message> context = toSpringAi(
                messages.lastMessages(conversationId, props.maxHistoryMessages()));

        String answer = chatClient.prompt()
                .system(props.systemPrompt())
                .messages(context)                   // enthält die neue Nutzernachricht bereits
                .call()
                .content();

        return messages.saveAssistantMessage(conversationId, answer);
    }

    private static List<Message> toSpringAi(List<ChatMessage> history) {
        return history.stream().<Message>map(m -> switch (m.getRole()) {
            case USER      -> new UserMessage(m.getContent());
            case ASSISTANT -> new AssistantMessage(m.getContent());
            case SYSTEM    -> new SystemMessage(m.getContent());
        }).toList();
    }
}
```

Hinweise:

- `MessageService` ist ein **eigener Bean** mit `@Transactional`-Methoden. Ruft `ChatService` seine eigenen `@Transactional`-Methoden direkt auf, greift das Proxy-Verhalten nicht.
- `lastMessages` lädt die letzten *N* Nachrichten absteigend und gibt sie in **chronologischer** Reihenfolge zurück.
- **Kontextlänge**: Zunächst über `max-history-messages` begrenzen (z. B. 20). Besser ist ein Zeichen- bzw. Token-Budget, das älteste Nachrichten verwirft. Der System-Prompt wird nie verworfen. Ollama kürzt zu lange Kontexte sonst stillschweigend.
- **Eine Anfrage pro Konversation gleichzeitig**: Läuft schon eine Generierung, mit `409 Conflict` antworten (z. B. Sperre pro Konversations-ID oder Status `PENDING`).
- **Fehler beim Modellaufruf**: Nutzernachricht bleibt gespeichert, Fehler wird sauber gemeldet, der Client kann erneut senden. Keine halbfertigen Assistenten-Nachrichten speichern.

### Titel

Nach dem ersten Austausch Titel erzeugen: einfach (erste ~60 Zeichen der Nutzernachricht) oder per zweitem, kurzen Modellaufruf ("Fasse als Titel mit höchstens fünf Wörtern zusammen"). Den Modellaufruf **asynchron** (`@Async`) ausführen, damit die Antwort nicht länger dauert. Schlägt er fehl, bleibt der einfache Titel.

### Neu generieren

Letzte Assistenten-Nachricht der Konversation löschen, dann mit dem vorhandenen Verlauf erneut aufrufen. Nur für die jeweils **letzte** Antwort erlauben.

## Streaming (Server-Sent Events)

Bekannte Chats zeigen die Antwort Wort für Wort. Spring AI unterstützt das mit `.stream().content()` (liefert `Flux<String>`).

**Protokoll**: Die Nutzdaten sind **JSON**, nicht roher Text. Nach der SSE-Spezifikation wird nach `data:` ein einzelnes führendes Leerzeichen entfernt, und Zeilenumbrüche würden auf mehrere `data:`-Zeilen verteilt. Rohe Tokens wie `" Hallo"` würden dadurch ihre Leerzeichen verlieren.

| `event` | `data` | Wann |
|---|---|---|
| `delta` | `{ "text": "…" }` | für jedes Textstück des Modells |
| `done` | `{ "messageId": "…" }` | nach dem Speichern der vollständigen Antwort |
| `error` | `{ "code": "…", "message": "…" }` | wenn die Erzeugung fehlschlägt (statt HTTP-Fehler, sobald der Stream läuft) |

```java
public record Delta(String text) {}
public record Done(UUID messageId) {}
public record StreamError(String code, String message) {}

@PostMapping(path = "/conversations/{id}/messages/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
public Flux<ServerSentEvent<Object>> stream(@PathVariable UUID id, @Valid @RequestBody SendMessageRequest req) {
    return chatService.streamMessage(id, req.content());
}
```

Im Service:

```java
public Flux<ServerSentEvent<Object>> streamMessage(UUID conversationId, String text) {
    messages.saveUserMessage(conversationId, text);                    // vor dem Stream, mit 404/409-Prüfung
    List<Message> context = toSpringAi(messages.lastMessages(conversationId, props.maxHistoryMessages()));
    StringBuilder acc = new StringBuilder();

    Flux<ServerSentEvent<Object>> deltas = chatClient.prompt()
            .system(props.systemPrompt()).messages(context)
            .stream().content()
            .doOnNext(acc::append)
            .map(t -> sse("delta", new Delta(t)));

    return deltas
            .concatWith(Mono.fromCallable(() -> {
                MessageDto saved = messages.saveAssistantMessage(conversationId, acc.toString());
                return sse("done", new Done(saved.id()));
            }).subscribeOn(Schedulers.boundedElastic()))
            .doOnCancel(() -> messages.saveAborted(conversationId, acc.toString()))   // Stopp durch den Nutzer
            .onErrorResume(e -> Flux.just(sse("error", new StreamError("MODEL_ERROR", "Antwort fehlgeschlagen"))));
}
```

- Teilstücke mitsammeln und am Ende **einmal** speichern. Bei Abbruch des Clients (`doOnCancel`) die bisherige Teilantwort mit Status `ABORTED` speichern (nur, wenn schon Text vorhanden ist).
- Blockierende DB-Zugriffe nicht auf Reaktor-Threads ausführen (`subscribeOn(Schedulers.boundedElastic())`).
- Die "Eine Anfrage pro Konversation gleichzeitig"-Sperre (`409`) gilt auch hier und wird **vor** dem Start des Streams geprüft, damit noch ein normaler HTTP-Status möglich ist. Fehler **nach** dem Start laufen über das `error`-Event.
- `Flux` im MVC-Projekt benötigt `spring-boot-starter-webflux` nur für die reaktiven Typen, der Server bleibt MVC. Alternative ohne WebFlux: `SseEmitter`.
- Der nginx-Proxy muss Buffering ausschalten (siehe Docker-Teil), sonst kommt der Stream gebündelt an.
- Der Regenerate-Endpunkt arbeitet genauso, löscht aber vorher die letzte Assistenten-Nachricht.
- **Titel**: Der einfache Titel (erste ~60 Zeichen) wird sofort gesetzt, die Modell-Variante danach asynchron. Das Frontend lädt die Konversationsliste nach `done` neu.

## Referenzcode (Kernklassen)

Vollständige Vorlage für die zentralen Klassen. Die vereinfachten Snippets weiter oben sind damit abgedeckt; bei Abweichungen gilt dieser Abschnitt. Paketpräfix: `de.bachelorthesis.backend`. Die Entity heißt `ChatMessage`, damit sie nicht mit `org.springframework.ai.chat.messages.Message` kollidiert.

### Migration der bestehenden Klassen

| Bestand | Umgang |
|---|---|
| `controllers/PromptController` (`POST /api/v1/prompt`) | beibehalten, mit `@Deprecated` markieren; entfernen, sobald das Frontend umgestellt ist |
| `services/PromptService` | bleibt für den alten Endpunkt; neue Logik kommt in `ChatService` (nutzt denselben `ChatClient`) |
| `model/Payload` | nur für den alten Endpunkt; neue Antworten nutzen die DTO-Records |
| `@CrossOrigin` am Controller | durch `CorsConfig` ersetzen |
| `System.out.println(prompt)` | entfernen (Datenschutz) |

Die neuen Klassen liegen in `config`, `controller` (`ConversationController`), `service`, `repository`, `model`, `dto`, `exception`.

### Model und Repositories

```java
public enum Role { USER, ASSISTANT, SYSTEM }
public enum MessageStatus { COMPLETE, ABORTED, ERROR }

@Entity
@Table(name = "conversation")
public class Conversation {
    @Id private UUID id;
    @Column(nullable = false, length = 200) private String title;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;

    protected Conversation() {}
    public Conversation(String title) {
        this.id = UUID.randomUUID(); this.title = title;
        this.createdAt = Instant.now(); this.updatedAt = this.createdAt;
    }
    public UUID getId() { return id; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void touch() { this.updatedAt = Instant.now(); }
}

@Entity
@Table(name = "message")
public class ChatMessage {
    @Id private UUID id;
    @Column(name = "conversation_id", nullable = false) private UUID conversationId;
    @Column(insertable = false, updatable = false) private Long seq;      // von der DB vergeben
    @Enumerated(EnumType.STRING) @Column(nullable = false) private Role role;
    @Column(nullable = false, columnDefinition = "text") private String content;
    @Enumerated(EnumType.STRING) @Column(nullable = false) private MessageStatus status;
    @Column(name = "created_at", nullable = false) private Instant createdAt;

    protected ChatMessage() {}
    public ChatMessage(UUID conversationId, Role role, String content, MessageStatus status) {
        this.id = UUID.randomUUID(); this.conversationId = conversationId;
        this.role = role; this.content = content; this.status = status; this.createdAt = Instant.now();
    }
    // Getter für id, conversationId, role, content, status, createdAt
}

public interface ConversationRepository extends JpaRepository<Conversation, UUID> {
    List<Conversation> findAllByOrderByUpdatedAtDesc();
}

public interface ChatMessageRepository extends JpaRepository<ChatMessage, UUID> {
    List<ChatMessage> findByConversationIdOrderBySeqAsc(UUID conversationId);
    List<ChatMessage> findByConversationIdOrderBySeqDesc(UUID conversationId, Pageable pageable);
    Optional<ChatMessage> findFirstByConversationIdOrderBySeqDesc(UUID conversationId);
    long countByConversationId(UUID conversationId);
}
```

### DTOs, Konfiguration, Fehler

```java
public record SendMessageRequest(@NotBlank @Size(max = 20_000) String content) {}
public record RenameRequest(@NotBlank @Size(max = 200) String title) {}
public record ConversationDto(UUID id, String title, Instant updatedAt) {}
public record MessageDto(UUID id, String role, String content, String status, Instant createdAt) {}

@ConfigurationProperties("app.chat")
public record ChatProperties(String systemPrompt, int maxHistoryMessages, int numCtx, int contextReserveTokens) {}
// in der Anwendungsklasse: @ConfigurationPropertiesScan

public class NotFoundException extends RuntimeException { public NotFoundException(String m) { super(m); } }
public class ConversationBusyException extends RuntimeException { public ConversationBusyException() { super("Antwort läuft bereits"); } }
public class PromptTooLongException extends RuntimeException { public PromptTooLongException() { super("Nachricht zu lang für das Kontextfenster"); } }

@RestControllerAdvice
public class GlobalExceptionHandler extends ResponseEntityExceptionHandler {   // behandelt Validierungsfehler (400)
    @ExceptionHandler(NotFoundException.class)
    ProblemDetail notFound(NotFoundException e) { return ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, e.getMessage()); }

    @ExceptionHandler(ConversationBusyException.class)
    ProblemDetail busy(ConversationBusyException e) { return ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, e.getMessage()); }

    @ExceptionHandler(PromptTooLongException.class)
    ProblemDetail tooLong(PromptTooLongException e) { return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, e.getMessage()); }

    @ExceptionHandler(RuntimeException.class)     // z. B. Ollama nicht erreichbar
    ProblemDetail model(RuntimeException e) {
        return ProblemDetail.forStatusAndDetail(HttpStatus.BAD_GATEWAY, "Das Sprachmodell ist nicht erreichbar");
    }
}

@Configuration
public class CorsConfig implements WebMvcConfigurer {
    @Value("${app.cors.allowed-origins}") private String[] origins;
    @Override public void addCorsMappings(CorsRegistry r) {
        r.addMapping("/api/**").allowedOrigins(origins).allowedMethods("GET", "POST", "PATCH", "DELETE");
    }
}
```

(`@ExceptionHandler(RuntimeException.class)` fängt als Auffangregel auch eigene Fehler ab: spezifischere Handler haben Vorrang, das Loggen des Stacktraces nicht vergessen.)

### Services

```java
@Service
public class ConversationService {
    private final ConversationRepository repo;
    // Konstruktor

    @Transactional public Conversation create() { return repo.save(new Conversation("Neue Konversation")); }
    @Transactional(readOnly = true) public List<Conversation> list() { return repo.findAllByOrderByUpdatedAtDesc(); }
    @Transactional(readOnly = true) public Conversation require(UUID id) {
        return repo.findById(id).orElseThrow(() -> new NotFoundException("Konversation nicht gefunden"));
    }
    @Transactional public Conversation rename(UUID id, String title) { var c = require(id); c.setTitle(title); c.touch(); return c; }
    @Transactional public void delete(UUID id) { require(id); repo.deleteById(id); }          // Nachrichten per ON DELETE CASCADE
    @Transactional public void setTitleIfDefault(UUID id, String candidate) {
        var c = require(id);
        if ("Neue Konversation".equals(c.getTitle())) c.setTitle(shorten(candidate, 60));
    }
    static String shorten(String s, int max) { var t = s.strip().replaceAll("\\s+", " "); return t.length() <= max ? t : t.substring(0, max - 1) + "…"; }
}

@Service
public class MessageService {
    private final ChatMessageRepository messages;
    private final ConversationService conversations;
    private final ChatProperties props;
    // Konstruktor

    @Transactional
    public ChatMessage saveUser(UUID cid, String text) {
        var c = conversations.require(cid);
        var m = messages.save(new ChatMessage(cid, Role.USER, text, MessageStatus.COMPLETE));
        c.touch();
        return m;
    }

    @Transactional
    public ChatMessage saveAssistant(UUID cid, String text, MessageStatus status) {
        var c = conversations.require(cid);
        var m = messages.save(new ChatMessage(cid, Role.ASSISTANT, text, status));
        c.touch();
        return m;
    }

    @Transactional(readOnly = true)
    public List<ChatMessage> history(UUID cid) {
        conversations.require(cid);
        return messages.findByConversationIdOrderBySeqAsc(cid);
    }

    /** Letzte Nachrichten, die in das Token-Budget passen (neueste immer enthalten), chronologisch sortiert. */
    @Transactional(readOnly = true)
    public List<ChatMessage> contextWindow(UUID cid) {
        int budget = props.numCtx() - props.contextReserveTokens() - TokenEstimator.estimate(props.systemPrompt());
        var recent = messages.findByConversationIdOrderBySeqDesc(cid, PageRequest.of(0, props.maxHistoryMessages()));
        Deque<ChatMessage> out = new ArrayDeque<>();
        int used = 0;
        for (ChatMessage m : recent) {                       // neu → alt
            int t = TokenEstimator.estimate(m.getContent());
            if (out.isEmpty() && t > budget) throw new PromptTooLongException();
            if (!out.isEmpty() && used + t > budget) break;
            out.addFirst(m); used += t;
        }
        return List.copyOf(out);
    }

    @Transactional
    public void deleteLastAssistantMessage(UUID cid) {
        messages.findFirstByConversationIdOrderBySeqDesc(cid)
                .filter(m -> m.getRole() == Role.ASSISTANT)
                .ifPresentOrElse(messages::delete, () -> { throw new NotFoundException("Keine Antwort zum Neu-Generieren"); });
    }

    @Transactional(readOnly = true)
    public boolean isFirstExchange(UUID cid) { return messages.countByConversationId(cid) == 2; }
}

public final class TokenEstimator {
    private TokenEstimator() {}
    public static int estimate(String text) { return text == null ? 0 : (text.length() + 2) / 3; }   // bewusst vorsichtig (Deutsch)
}

@Component
public class GenerationRegistry {        // höchstens eine laufende Antwort pro Konversation
    private final Set<UUID> active = ConcurrentHashMap.newKeySet();
    public void acquire(UUID id) { if (!active.add(id)) throw new ConversationBusyException(); }
    public void release(UUID id) { active.remove(id); }
}
```

### ChatService (Streaming und Fallback ohne Stream)

```java
@Service
public class ChatService {
    private final ChatClient chatClient;
    private final MessageService messages;
    private final ConversationService conversations;
    private final GenerationRegistry registry;
    private final ChatProperties props;

    public ChatService(ChatClient.Builder builder, MessageService messages, ConversationService conversations,
                       GenerationRegistry registry, ChatProperties props) {
        this.chatClient = builder.build();
        this.messages = messages; this.conversations = conversations; this.registry = registry; this.props = props;
    }

    /** Antwort am Stück (optionaler Endpunkt). */
    public MessageDto send(UUID cid, String text) {
        registry.acquire(cid);
        try {
            messages.saveUser(cid, text);
            String answer = chatClient.prompt().system(props.systemPrompt())
                    .messages(toSpringAi(messages.contextWindow(cid))).call().content();
            return finish(cid, answer, text);
        } finally { registry.release(cid); }
    }

    public Flux<ServerSentEvent<Object>> stream(UUID cid, String text) {
        registry.acquire(cid);                                // wirft 409 vor Beginn des Streams
        try {
            messages.saveUser(cid, text);
            return generate(cid, text);
        } catch (RuntimeException e) { registry.release(cid); throw e; }
    }

    public Flux<ServerSentEvent<Object>> regenerate(UUID cid) {
        registry.acquire(cid);
        try {
            messages.deleteLastAssistantMessage(cid);
            return generate(cid, null);
        } catch (RuntimeException e) { registry.release(cid); throw e; }
    }

    private Flux<ServerSentEvent<Object>> generate(UUID cid, String firstUserText) {
        List<Message> context = toSpringAi(messages.contextWindow(cid));    // kann PromptTooLongException werfen
        StringBuilder acc = new StringBuilder();
        AtomicBoolean finished = new AtomicBoolean(false);

        return chatClient.prompt().system(props.systemPrompt()).messages(context)
                .stream().content()
                .doOnNext(acc::append)
                .map(t -> sse("delta", new Delta(t)))
                .concatWith(Mono.fromCallable(() -> {
                    finished.set(true);
                    var saved = finish(cid, acc.toString(), firstUserText);
                    return sse("done", new Done(saved.id()));
                }).subscribeOn(Schedulers.boundedElastic()))
                .onErrorResume(e -> {
                    finished.set(true);
                    log.error("Modellfehler", e);
                    return Flux.just(sse("error", new StreamError("MODEL_ERROR", "Antwort fehlgeschlagen")));
                })
                .doOnCancel(() -> {                           // Nutzer hat gestoppt
                    if (!finished.get() && acc.length() > 0) messages.saveAssistant(cid, acc.toString(), MessageStatus.ABORTED);
                })
                .doFinally(sig -> registry.release(cid));
    }

    private MessageDto finish(UUID cid, String answer, String firstUserText) {
        var saved = messages.saveAssistant(cid, answer, MessageStatus.COMPLETE);
        if (firstUserText != null && messages.isFirstExchange(cid)) conversations.setTitleIfDefault(cid, firstUserText);
        return toDto(saved);
    }

    private static List<Message> toSpringAi(List<ChatMessage> history) {
        return history.stream().<Message>map(m -> switch (m.getRole()) {
            case USER -> new UserMessage(m.getContent());
            case ASSISTANT -> new AssistantMessage(m.getContent());
            case SYSTEM -> new SystemMessage(m.getContent());
        }).toList();
    }

    private static ServerSentEvent<Object> sse(String event, Object data) {
        return ServerSentEvent.<Object>builder(data).event(event).build();   // Jackson serialisiert zu JSON
    }
    // toDto(ChatMessage) mappt auf MessageDto (role/status als Enum-Name, createdAt)
}
```

Hinweise: `Delta`, `Done`, `StreamError` sind die Records aus dem Streaming-Abschnitt. Die SSE-Nutzdaten werden als JSON serialisiert (`ServerSentEvent<Object>` mit `Content-Type: text/event-stream`). Bei `regenerate` ist `firstUserText` `null`, damit der Titel nicht neu gesetzt wird. Die Race-Condition zwischen `doOnCancel` und `Mono.fromCallable` ist durch `finished` abgesichert.

### Controller

```java
@RestController
@RequestMapping("/api/v1/conversations")
public class ConversationController {
    // Services per Konstruktor: ConversationService, MessageService, ChatService

    @PostMapping @ResponseStatus(HttpStatus.CREATED)
    public ConversationDto create() { return toDto(conversations.create()); }

    @GetMapping
    public List<ConversationDto> list() { return conversations.list().stream().map(this::toDto).toList(); }

    @GetMapping("/{id}/messages")
    public List<MessageDto> messages(@PathVariable UUID id) { return messageService.history(id).stream().map(this::toDto).toList(); }

    @PatchMapping("/{id}")
    public ConversationDto rename(@PathVariable UUID id, @Valid @RequestBody RenameRequest req) { return toDto(conversations.rename(id, req.title())); }

    @DeleteMapping("/{id}") @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable UUID id) { conversations.delete(id); }

    @PostMapping(path = "/{id}/messages/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public Flux<ServerSentEvent<Object>> stream(@PathVariable UUID id, @Valid @RequestBody SendMessageRequest req) {
        return chatService.stream(id, req.content());
    }

    @PostMapping(path = "/{id}/messages/regenerate/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public Flux<ServerSentEvent<Object>> regenerate(@PathVariable UUID id) { return chatService.regenerate(id); }

    @PostMapping("/{id}/messages") @ResponseStatus(HttpStatus.CREATED)
    public MessageDto send(@PathVariable UUID id, @Valid @RequestBody SendMessageRequest req) { return chatService.send(id, req.content()); }
}
```

### Timeouts

Auf CPU kann die Zeit bis zum ersten Token mit langem Verlauf mehrere Minuten betragen. Alle Stufen müssen das aushalten:

- **nginx**: `proxy_read_timeout` auf mindestens 600 s (im Docker-Teil weiter unten) und `proxy_buffering off`.
- **Spring MVC**: `spring.mvc.async.request-timeout` (siehe Konfiguration), sonst bricht der Stream nach dem Container-Standard ab.
- **HTTP-Client zu Ollama**: Read-Timeout auf mehrere Minuten setzen, z. B. über einen angepassten `RestClient.Builder`/`WebClient` oder (ab Spring Boot 3.4) `spring.http.client.read-timeout`. Wirksamkeit mit der verwendeten Spring-AI-Version prüfen, weil der Ollama-Client je nach Version einen anderen Client nutzt.
- **Frontend**: kein eigenes Timeout auf der Stream-Verbindung; stattdessen nach einigen Sekunden den Hinweis "Das Modell denkt nach …" anzeigen.
- Optional ein **Heartbeat** (SSE-Kommentarzeile alle ~15 s per `Flux.interval`), falls ein Proxy untätige Verbindungen trennt; der Parser im Frontend ignoriert Kommentarzeilen.

## Ollama, Kontext und Speicher (Windows-Host, AMD-GPU)

### Zielsystem

Entwicklung und Betrieb laufen auf einem Windows-Rechner mit **Ryzen 7 3700X, 32 GB RAM und AMD Radeon RX 6700 XT (12 GB VRAM)**. Backend, Datenbank und Frontend laufen in Docker, **Ollama läuft nativ auf dem Windows-Host**, damit es die GPU nutzen kann. Begründung: Die Ollama-Doku nennt für GPU-Beschleunigung in Docker nur das nvidia-container-toolkit; einen Weg für AMD-Karten in Docker unter Windows habe ich nicht belegt gefunden. Das Backend erreicht Ollama über `http://host.docker.internal:11434`.

### Ollama auf Windows einrichten

1. Aktuelle Ollama-Version für Windows und aktuellen AMD-Grafiktreiber installieren.
2. Umgebungsvariablen als Benutzervariablen setzen (Windows-Einstellungen → Umgebungsvariablen) und Ollama danach neu starten:
   - `OLLAMA_KEEP_ALIVE=30m` (Standard laut Doku: 5 Minuten, danach wird das Modell entladen)
   - `OLLAMA_HOST=0.0.0.0:11434`, falls der Container Ollama sonst nicht erreicht (Standard ist laut Doku `127.0.0.1`). Den Port nur lokal erreichbar halten (Windows-Firewall). **Zu testen**: Docker Desktop leitet `host.docker.internal` teils auch auf Loopback weiter.
   - optional `OLLAMA_FLASH_ATTENTION=1` und `OLLAMA_KV_CACHE_TYPE=q8_0` zum Sparen von KV-Cache-Speicher (Namen und Wirkung vor dem Einsatz gegen die Ollama-Doku der installierten Version prüfen).
3. Modell laden: `ollama pull jobautomation/OpenEuroLLM-German`.
4. **GPU-Nutzung prüfen**: Modell starten, in einem zweiten Terminal `ollama ps` ausführen. Die Spalte `PROCESSOR` zeigt `100% GPU`, eine Aufteilung GPU/CPU oder `100% CPU`.

### Risiko: RX 6700 XT ist nicht offiziell unterstützt

- Die offizielle Hardware-Liste von Ollama führt bei den Radeon-RX-Karten für Windows die Serien 7000 sowie 6800 und 6900 auf. Die RX 6700 XT fehlt (Quelle 4).
- Der in der Ollama-Doku beschriebene Override `HSA_OVERRIDE_GFX_VERSION` steht dort unter **Linux** (Quelle 5). Unter Windows ist er nach Drittquellen nicht wirksam (Quelle 8).
- Als zusätzlicher Weg nennt die Doku **Vulkan** für Windows und Linux (Quelle 5). Ob das für die RX 6700 XT stabil funktioniert, ist **nicht belegt**; ein Drittbericht zur gleichen Karte unter Windows meldet, dass Ollama die GPU nicht erkannte (Quelle 9).
- **Entscheidung des Projekts**: Gemessen sind 88 % CPU / 12 % GPU. Der Betrieb mit überwiegender CPU-Last und längeren Antwortzeiten ist **akzeptiert** und blockiert den Codebau nicht. Eine GPU-Optimierung ist optional. Falls sie später gewünscht ist, gibt es drei Wege:
  1. Neuere Ollama-Version bzw. Vulkan-Einstellungen aus der Doku der installierten Version ausprobieren.
  2. Ein kleineres Modell wählen, das auch auf dem Ryzen 7 3700X erträglich schnell ist (nur `OLLAMA_MODEL` ändern).
  3. Statt Ollama einen `llama.cpp`-Server mit Vulkan-Build nutzen. Er bietet eine OpenAI-kompatible API; im Backend wäre dann der Spring-AI-OpenAI-Starter nötig. Das ist ein größerer Umbau und nur sinnvoll, wenn Ollama die GPU nicht nutzt.
- Ob die Karte genutzt wird, entscheidet über die Antwortzeit: Auf der CPU läuft ein 12B-Modell deutlich langsamer (Größenordnung selbst messen, nicht aus diesem Skill übernehmen).

### Diagnose (optional): Modell läuft überwiegend auf der CPU

**Gemessener Stand (Zielsystem, erster Test):** `ollama ps` zeigt für `jobautomation/OpenEuroLLM-German` in der Spalte `PROCESSOR` **88 % CPU / 12 % GPU**. Die GPU wird also erkannt, aber nur etwa ein Achtel des Modells liegt im VRAM (grob 1 GB der 8,1 GB). Erwartet wären bei 12 GB VRAM deutlich mehr. Die Ursache ist **noch nicht geklärt**; mögliche Gründe sind wenig freier VRAM (andere Programme, Windows-Desktop), eine sehr vorsichtige Speicherschätzung von Ollama bei der gewählten Kontextlänge oder eine begrenzte VRAM-Meldung über den verwendeten GPU-Pfad.

Nur bei Bedarf durchführen. Vorgehen, jeweils Ergebnis notieren:

1. **Bedingungen festhalten**: `ollama ps` auch mit der Spalte `CONTEXT` aufnehmen (geladene Kontextlänge) und den freien VRAM vor dem Laden im Task-Manager (Leistung → GPU → Dedizierter GPU-Speicher) ablesen. Browser, Spiele und andere GPU-Programme schließen, Modell mit `ollama stop <modell>` entladen und neu laden.
2. **Kontext senken**: In `ollama run` per `/set parameter num_ctx 2048` ein kleineres Fenster setzen, neu laden, `PROCESSOR` erneut prüfen.
3. **Server-Log lesen**: Ordner `%LOCALAPPDATA%\Ollama` öffnen (`server.log`). Für mehr Details die Ollama-App im Tray beenden und in PowerShell `$env:OLLAMA_DEBUG="1"` setzen, dann `& "ollama app.exe"` starten (Quelle 10). In der GPU-Erkennung steht, welche GPU-Bibliothek genutzt wird und wie viel VRAM Ollama sieht; die Wortwahl variiert je nach Version.
4. **Kontrolltest mit kleinem Modell** (z. B. `gemma3:4b`, in einer Beispielausgabe 4,7 GB, Quelle 7): Zeigt es `100% GPU`, funktioniert die GPU grundsätzlich und das Problem liegt an der Modellgröße bzw. der VRAM-Schätzung. Läuft auch das kleine Modell überwiegend auf der CPU, liegt es an Treiber, Erkennung oder Backend (Vulkan/ROCm).
5. **Geschwindigkeit messen**: `ollama run <modell> --verbose` gibt am Ende die Token-Rate an (`eval rate`). Diese Messwerte (mit Modell, `num_ctx`, `PROCESSOR`-Anteil) sind die Grundlage für Aussagen in der Arbeit.
6. **Entscheiden**: Bleibt der GPU-Anteil klein, Modell wechseln (nur `OLLAMA_MODEL` ändern) oder die CPU-Geschwindigkeit akzeptieren. Bei einem Treiber- oder Erkennungsproblem zuerst AMD-Treiber und Ollama-Version aktualisieren. Erst danach den `llama.cpp`-Weg erwägen (siehe oben).

### Kontextfenster

Das Kontextfenster (`num_ctx`) ist die Gesamtmenge an Tokens, die das Modell pro Anfrage sieht: System-Prompt + Verlauf + neue Frage + Antwort. Es **kostet Speicher** (KV-Cache) und ist **nicht** identisch mit dem maximalen Kontext, den das Modell laut Modellkarte kann.

- **Standard** laut Ollama-Doku: 4096 Tokens bei unter 24 GiB VRAM (Quelle 3). Das Modell selbst liefert in seinen Parametern sogar nur **2048** mit (Quelle 1). Der Wert muss daher explizit gesetzt werden: Spring-AI-Option `spring.ai.ollama.chat.options.num-ctx` (Property-Name gegen die verwendete Spring-AI-Version prüfen).
- Ollama **kürzt zu lange Eingaben ohne Fehlermeldung**. Das Backend begrenzt den Verlauf deshalb selbst (siehe Token-Budget).
- **Token-Budget statt Nachrichtenzahl**: `max-history-messages` ist nur ein Grobschutz. Besser: aus `num_ctx` ein Budget ableiten (`num_ctx − Reserve für die Antwort`, z. B. 1024), Nachrichten von neu nach alt auffüllen, ältere weglassen. Tokens grob schätzen (Deutsch etwa 1 Token je 3 Zeichen, bewusst vorsichtig). System-Prompt immer behalten, neueste Nutzerfrage nie abschneiden. Passt selbst diese nicht, `400` mit klarer Meldung.

### Festgelegtes Modell: `jobautomation/OpenEuroLLM-German`

Laut Ollama-Seite ein auf Deutsch feinjustiertes **Gemma 3** mit **12,2 Mrd. Parametern**, **Q4_K_M**, **8,1 GB** groß (Quelle 1). Folgen für das Zielsystem:

- **VRAM**: 12 GB VRAM nehmen die 8,1 GB Gewichte auf; für KV-Cache und Puffer bleiben etwa 3 bis 4 GB. Das ist bei `num_ctx` 8192 **knapp**. Ollama lagert dann einzelne Schichten auf die CPU aus (sichtbar unter `PROCESSOR` in `ollama ps`), was die Geschwindigkeit senkt. Mit `num_ctx` 4096 beginnen und schrittweise erhöhen, solange `ollama ps` überwiegend GPU zeigt.
- **KV-Cache-Größe**: Der Gemma-3-Report beschreibt Sliding-Window-Attention (5 lokale auf 1 globale Schicht, Fenster 1024), um den KV-Cache zu verkleinern (Quelle 6). Seine Tabelle 3 nennt für das 12B-Modell 6,6 GB (Int4, ohne KV) gegenüber 21,5 GB mit KV bei 32k Kontext; die Differenz von etwa 15 GB ist eine eigene Subtraktion (Quelle 6). Linear auf 8k umgerechnet ergäbe das etwa 3,7 GB. Wie viel Ollama tatsächlich belegt, hängt von dessen Umsetzung ab. **Als Planungswert 1 bis 4 GB bei 8k annehmen und messen.**
- **Systemspeicher**: Bei Teil-Auslagerung auf die CPU wird der Arbeitsspeicher genutzt; 32 GB reichen dafür.
- **Kontext**: Die Modellseite nennt widersprüchlich 8K (Beschreibung) und 128K (Tag-Übersicht, das ist der Wert des Basismodells) (Quelle 1). Als sicherer Wert gilt 8192; höher nur nach Test mit echten Langverläufen.
- **Erster Aufruf**: Das Laden der über 8 GB dauert; für die erste Anfrage großzügiges Timeout einplanen. `OLLAMA_KEEP_ALIVE` verhindert häufiges Entladen.
- **System-Prompt**: Das Modell-Template kennt keine eigene System-Rolle und gibt System-Nachrichten als Nutzer-Runde aus (Quelle 1). Das funktioniert; den eigenen System-Prompt kurz halten, weil er in jedem Aufruf im Kontext liegt.
- **Lizenz**: Die Readme nennt Apache 2.0, die hinterlegte Lizenzdatei **CC BY-NC-SA 4.0** (nicht kommerziell) sowie die Gemma-Nutzungsbedingungen (Quelle 1). Für eine Abschlussarbeit meist unkritisch, bei kommerzieller Nutzung vorher klären.

## Weitere Backend-Themen

- **Konfiguration** über `application.yml` und Umgebungsvariablen, keine festen Werte im Code:

```yaml
spring:
  datasource:
    url: ${DB_URL:jdbc:postgresql://localhost:5432/chat}
    username: ${DB_USER:chat}
    password: ${DB_PASSWORD:chat}
  jpa:
    hibernate.ddl-auto: validate
    open-in-view: false
  flyway.enabled: true
  ai.ollama:
    base-url: ${OLLAMA_BASE_URL:http://localhost:11434}
    chat.options.model: ${OLLAMA_MODEL:jobautomation/OpenEuroLLM-German}
    chat.options.num-ctx: ${OLLAMA_NUM_CTX:8192}

app:
  chat:
    system-prompt: "Du bist ein hilfreicher Assistent."
    max-history-messages: 20
    num-ctx: ${OLLAMA_NUM_CTX:8192}          # gleicher Wert wie bei Ollama, Grundlage des Token-Budgets
    context-reserve-tokens: 1024   # Platz für die Antwort
  cors.allowed-origins: ${CORS_ORIGINS:http://localhost:4200}

spring.mvc.async.request-timeout: 900000   # ms; lange SSE-Antworten nicht nach 30 s abbrechen

management.endpoints.web.exposure.include: health
```

- **Modellname und Spring-AI-Property-Pfade** gegen die verwendete Spring-AI-Version prüfen; die Property-Namen haben sich zwischen Versionen geändert.
- **Timeouts**: HTTP-Client zum Modell mit großzügigem Read-Timeout konfigurieren (lokale Modelle sind langsam).
- **CORS** zentral über `WebMvcConfigurer` mit konfigurierbaren Origins, statt `@CrossOrigin` an einzelnen Methoden. Im Docker-Betrieb entfällt CORS, weil nginx Frontend und `/api` unter einer Adresse ausliefert.
- **Fehlerbehandlung**: `@RestControllerAdvice` mit `ProblemDetail` (RFC 9457) für einheitliche Fehlerantworten.
- **Logging**: `System.out.println` durch SLF4J ersetzen. Prompts und Antworten **nicht** auf `INFO` loggen (Datenschutz), höchstens auf `DEBUG`.
- **Actuator** nur mit `health` öffnen; wird für den Docker-Healthcheck gebraucht.
- **Abhängigkeiten** (Maven/Gradle zuerst im Projekt prüfen): `spring-boot-starter-web`, `-data-jpa`, `-validation`, `-actuator`, `flyway-core`, `flyway-database-postgresql`, `postgresql`, bestehender Spring-AI-Ollama-Starter.

## Docker-Deployment

Ziel: `docker compose up --build` startet die komplette Anwendung. Nach außen ist nur der Frontend-Port erreichbar.

### Backend: `backend/Dockerfile`

```dockerfile
# --- Build ---
FROM eclipse-temurin:21-jdk AS build
WORKDIR /app
COPY pom.xml mvnw ./
COPY .mvn .mvn
RUN ./mvnw -q dependency:go-offline
COPY src src
RUN ./mvnw -q package -DskipTests

# --- Runtime ---
FROM eclipse-temurin:21-jre-alpine
RUN addgroup -S app && adduser -S app -G app
WORKDIR /app
COPY --from=build /app/target/*.jar app.jar
USER app
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "app.jar"]
```

(Bei Gradle entsprechend `./gradlew bootJar` und `build/libs/*.jar`. Java-Version an das Projekt anpassen.)

### Frontend: `frontend/Dockerfile`

```dockerfile
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build -- --configuration production

FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
# Pfad aus angular.json prüfen: meist dist/<projektname>/browser
COPY --from=build /app/dist/<projektname>/browser /usr/share/nginx/html
EXPOSE 80
```

### nginx: `frontend/nginx.conf`

```nginx
server {
  listen 80;
  root /usr/share/nginx/html;
  index index.html;

  location /api/ {
    proxy_pass http://backend:8080/api/;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 600s;        # langsame Modellantworten (CPU)
    proxy_buffering off;            # nötig für Streaming (SSE)
  }

  location / {
    try_files $uri $uri/ /index.html;   # Angular-Routing
  }
}
```

Im Frontend ist `API_BASE_URL` in Produktion einfach `/api` (gleicher Ursprung, kein CORS).

### Orchestrierung: `docker-compose.yml`

```yaml
services:
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: chat
      POSTGRES_USER: ${DB_USER}
      POSTGRES_PASSWORD: ${DB_PASSWORD}
    volumes:
      - db-data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${DB_USER} -d chat"]
      interval: 5s
      timeout: 3s
      retries: 10
    restart: unless-stopped

  # Ollama läuft standardmäßig NICHT in Docker, sondern nativ auf dem Windows-Host (GPU).
  # Nur als CPU-Fallback: docker compose --profile cpu-ollama up
  ollama:
    profiles: ["cpu-ollama"]
    image: ollama/ollama
    mem_limit: ${OLLAMA_MEM_LIMIT:-16g}
    environment:
      OLLAMA_KEEP_ALIVE: 30m
    volumes:
      - ollama-data:/root/.ollama
    restart: unless-stopped

  backend:
    build: ./backend
    environment:
      DB_URL: jdbc:postgresql://db:5432/chat
      DB_USER: ${DB_USER}
      DB_PASSWORD: ${DB_PASSWORD}
      OLLAMA_BASE_URL: ${OLLAMA_BASE_URL:-http://host.docker.internal:11434}   # Ollama auf dem Windows-Host
      OLLAMA_MODEL: ${OLLAMA_MODEL:-jobautomation/OpenEuroLLM-German}
      OLLAMA_NUM_CTX: ${OLLAMA_NUM_CTX:-8192}
    depends_on:
      db:
        condition: service_healthy
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://localhost:8080/actuator/health"]
      interval: 10s
      timeout: 3s
      retries: 10
    restart: unless-stopped

  frontend:
    build: ./frontend
    ports:
      - "80:80"
    depends_on:
      backend:
        condition: service_healthy
    restart: unless-stopped

volumes:
  db-data:
  ollama-data:      # nur für das Profil cpu-ollama
```

Wichtige Punkte:

- **Secrets und Einstellungen** (`DB_USER`, `DB_PASSWORD`, `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `OLLAMA_NUM_CTX`) stehen in einer `.env`-Datei neben der Compose-Datei, die **nicht** ins Git gehört (`.gitignore`). Eine `.env.example` ohne echte Werte einchecken.
- **Nur `frontend` veröffentlicht einen Port.** Datenbank und Backend sind nur im internen Docker-Netz erreichbar. Ollama läuft auf dem Host und sollte nur lokal erreichbar sein.
- **Daten bleiben erhalten** durch das Volume `db-data`. Die Modelle liegen im Ollama-Verzeichnis des Windows-Hosts (`ollama pull <modellname>` dort ausführen).
- **Ollama auf dem Host** ist der Standardweg, weil nur so die AMD-GPU nutzbar ist. Docker Desktop stellt dem Container den Host unter `host.docker.internal` bereit. Auf einem Linux-Server wäre zusätzlich `extra_hosts: ["host.docker.internal:host-gateway"]` nötig.
- **CPU-Fallback im Container**: Profil `cpu-ollama` starten, `OLLAMA_BASE_URL=http://ollama:11434` setzen und das Modell mit `docker compose exec ollama ollama pull <modellname>` laden. Für das 12B-Modell dem Container mindestens 12 GB (`OLLAMA_MEM_LIMIT`) geben; die Geschwindigkeit ist dann auf CPU-Niveau.
- **`.dockerignore`** in `backend/` und `frontend/` (`target/`, `node_modules/`, `dist/`, `.git`), damit Build-Kontexte klein bleiben.
- **Entwicklung**: Für lokales Arbeiten nur die Datenbank per Compose starten (`docker compose up db`) und Backend sowie Frontend (`ng serve`) direkt laufen lassen; das Backend nutzt dann den Standardwert `http://localhost:11434` für das native Ollama.

## Tests

- **Repository-Tests** mit Testcontainers (echtes PostgreSQL) statt H2, damit Flyway-Migrationen und SQL-Verhalten getestet werden.
- **Service-Test für Folgefragen**: `ChatClient` bzw. `ChatModel` mocken, zwei Nachrichten senden und prüfen, dass der **zweite** Modellaufruf die erste Frage und Antwort im Kontext enthält.
- **Controller-Tests** mit `MockMvc`: Validierung (leerer Inhalt → 400), unbekannte Konversation (→ 404), Erfolgsfall (→ 201).
- Test für die Kontextbegrenzung (Token-Budget überschritten, älteste Nachrichten fallen weg, System-Prompt und neueste Frage bleiben).
- Stream-Test: `ChatModel` liefert mehrere Teilstücke, der Client erhält `delta`-Events mit unverändertem Leerzeichen-Verhalten, danach `done`; die gespeicherte Antwort ist die Summe der Deltas. Zusätzlich Abbruch mitten im Stream (Teilantwort `ABORTED`).
- Smoke-Test des Gesamtsystems: `docker compose up`, Konversation anlegen, zwei Nachrichten senden, Verlauf abrufen, Container neu starten, Verlauf ist noch da.

## Arbeitsablauf für Claude

1. **Bestand lesen**: Build-Tool (`pom.xml`/`build.gradle`), Spring-Boot- und Spring-AI-Version, vorhandene Konfiguration prüfen, bevor Abhängigkeiten oder Property-Namen festgelegt werden.
2. **In kleinen, lauffähigen Schritten umbauen**:
   1. Datenbank und Flyway-Migration, Entities, Repositories
   2. Konversations-CRUD (anlegen, listen, umbenennen, löschen)
   3. `sendMessage` mit Verlauf (Folgefragen), Token-Budget und Tests
   4. Streaming-Endpunkt (SSE, JSON-Events) samt Abbruchbehandlung
   5. Titel, Neu generieren, Fehlerbehandlung
   6. Docker (Backend, Frontend, Compose; Ollama nativ auf dem Host)
3. **Alten Endpunkt nicht sofort löschen**, sondern als veraltet markieren, bis das Frontend umgestellt ist.
4. **Vollständige Dateien liefern** mit Paketnamen und Pfad im Projekt, nichts mit "…" abkürzen.
5. **API-Änderungen dokumentieren**: Nach jeder Änderung am Vertrag eine kurze Tabelle (Pfad, Request, Response) ausgeben, damit das Frontend (siehe Skill `angular-llm-chat-frontend`) angepasst werden kann. Dort entfallen mit der neuen API `buildPrompt` und der Text-Request, stattdessen arbeitet das Frontend mit `conversationId` und JSON.
6. **Festgelegt** ist: Streaming wird genutzt, Einzelnutzerbetrieb ohne Authentifizierung, Zielsystem Windows (Ryzen 7 3700X, 32 GB RAM, RX 6700 XT), Ollama nativ auf dem Host, Modell `jobautomation/OpenEuroLLM-German`. Längere Antwortzeiten durch überwiegende CPU-Last sind akzeptiert; daher großzügige Timeouts (siehe "Timeouts"), aber keine GPU-Optimierung im Code. Das Standard-`num_ctx` bleibt 8192; bei Speicherproblemen auf 4096 senken.

## Quellen und Belegstatus

Angaben zum Hardwarebedarf sind in der Arbeit zu belegen. **Belegt** sind nur die Aussagen mit Quellennummer; alles andere in diesem Skill (Rechenformeln, Größenordnungen, Variablennamen) ist Schätzung oder Erfahrungswissen und muss vor einer Zitierung gemessen oder gegen die Doku der installierten Version geprüft werden.

| Nr. | Quelle | Belegt |
|---|---|---|
| 1 | Ollama-Modellseite `jobautomation/OpenEuroLLM-German` (https://ollama.com/jobautomation/OpenEuroLLM-German:latest, Tag-Übersicht unter `/tags`) | Basis Gemma 3, 12,2B, Q4_K_M, 8,1 GB, Standard-`num_ctx` 2048, Template, Lizenzangaben, Widerspruch 8K/128K |
| 2 | Ollama-FAQ (https://docs.ollama.com/faq) | Standard-Kontext 4096, `OLLAMA_CONTEXT_LENGTH`, Modell bleibt 5 Minuten im Speicher, Standard-Bindung 127.0.0.1 (`OLLAMA_HOST`), Docker-GPU nur über nvidia-container-toolkit |
| 3 | Ollama-Doku "Context length" (https://docs.ollama.com/context-length) | Standard-Kontext nach VRAM (unter 24 GiB: 4k), Prüfung mit `ollama ps` |
| 4 | Ollama-Doku "Hardware support" (https://docs.ollama.com/gpu.md) | Liste unterstützter AMD-Karten (RX 6700 XT nicht enthalten) |
| 5 | Ollama-Doku "GPU" (https://docs.ollama.com/gpu) | `HSA_OVERRIDE_GFX_VERSION` unter Linux, Vulkan als zusätzlicher Weg |
| 6 | Gemma 3 Technical Report, arXiv:2503.19786 (https://arxiv.org/abs/2503.19786) | 5:1 lokale/globale Schichten, Fenster 1024, Tabelle 3 (Speicher mit/ohne KV bei 32k) |
| 7 | NixOS-Wiki "Ollama" (https://wiki.nixos.org/wiki/Ollama), Drittquelle | RX 6700 XT meldet sich als gfx1031, Override auf 10.3.0 |
| 8 | "AMD ROCm Setup for Local LLMs (2026)" (https://openclawdc.com/blog/amd-rocm-setup-local-llm/), Drittquelle | Override unter Windows nicht unterstützt, Vulkan als Ausweg |
| 9 | Community-Anleitung zur RX 6700 XT unter Windows (https://github.com/fpresiado/Future-AI-ROCM-support), Drittquelle, Einzelfall | Bericht, dass Ollama die Karte nicht nutzte |
| 10 | Ollama-Doku "Troubleshooting" (https://docs.ollama.com/troubleshooting) | Log-Ort unter Windows (`%LOCALAPPDATA%\Ollama`), `OLLAMA_DEBUG` |

Eigene Schätzungen (nicht belegt): KV-Cache-Formel und Modellparameter-Annahmen, "1 bis 4 GB bei 8k", Laufzeit-Overhead, Geschwindigkeitsangaben, Variablennamen `OLLAMA_KV_CACHE_TYPE` und `OLLAMA_KEEP_ALIVE`, Spring-AI-Property-Namen.


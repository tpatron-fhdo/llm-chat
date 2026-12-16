# LLM-Chat (OpenEuroLLM)

Chat-Anwendung für Sprachmodelle: Angular-Frontend, Spring-Boot-Backend (Spring AI, Ollama), PostgreSQL.
Folgefragen, mehrere Unterhaltungen mit gespeichertem Verlauf, Antworten werden per Server-Sent Events gestreamt.

```
Browser ──► nginx (Frontend) ──/api──► Spring Boot ──► PostgreSQL
                                           └── host.docker.internal:11434 ──► Ollama (nativ auf dem Windows-Host)
```

## Starten (Docker)

1. Ollama für Windows installieren, Modell laden: `ollama pull jobautomation/OpenEuroLLM-German`
2. `.env.example` nach `.env` kopieren und `DB_PASSWORD` ändern.
3. `docker compose up --build`, danach läuft die Anwendung unter http://localhost.

Falls der Container Ollama nicht erreicht: in Windows die Umgebungsvariable `OLLAMA_HOST=0.0.0.0:11434` setzen,
Ollama neu starten und den Port per Firewall nur lokal erreichbar halten.
Ollama im Container (nur CPU): `docker compose --profile cpu-ollama up --build` und `OLLAMA_BASE_URL=http://ollama:11434` setzen.

## Entwickeln

```
docker compose up db                 # nur die Datenbank
cd backend && mvn spring-boot:run    # Backend auf :8080 (Ollama lokal auf :11434)
cd frontend && npm ci && npm start   # Frontend auf :4200, /api wird per Proxy an :8080 weitergeleitet
```

## Tests

```
cd frontend && npm test              # Vitest (Store, SSE-Parser, Markdown-Sicherheit, Eingabefeld)
cd backend && mvn test               # Unit-Tests; der Repository-Test benötigt Docker (Testcontainers)
```

## API (Basis `/api/v1`)

| Methode | Pfad | Zweck |
|---|---|---|
| POST | `/conversations` | Unterhaltung anlegen |
| GET | `/conversations` | Liste, neueste zuerst |
| GET | `/conversations/{id}/messages` | Verlauf |
| PATCH | `/conversations/{id}` | umbenennen (`{ "title": "…" }`) |
| DELETE | `/conversations/{id}` | löschen |
| POST | `/conversations/{id}/messages/stream` | Nachricht senden, Antwort als SSE (`delta`, `done`, `error`) |
| POST | `/conversations/{id}/messages/regenerate/stream` | letzte Antwort neu erzeugen / erneut versuchen |
| POST | `/conversations/{id}/messages` | Antwort am Stück (optional) |

Der alte Endpunkt `POST /api/v1/prompt` ist als veraltet markiert und kann entfernt werden.

## Offene Punkte

- Logo: Im Kopfbereich steht ein Textschriftzug; Logo-Datei einsetzen (Platzhalter im Template von `chat-page`).
- Das Backend wurde ohne Maven-Zugriff geschrieben und nur auf Syntax geprüft; erster `mvn test` und Start stehen aus.
- Spring-Boot- und Spring-AI-Versionen in `backend/pom.xml` an das bestehende Projekt angleichen.

---
name: angular-llm-chat-frontend
description: Entwicklung des Frontends einer Chat-Anwendung für Sprachmodelle (LLMs) mit Angular und TypeScript. Verwende diesen Skill immer, wenn es um Architektur, Komponenten, State-Management, Anbindung der Backend-REST-Schnittstelle, Markdown-Rendering, Chat-UI/UX, Barrierefreiheit, Tests oder Projektstruktur eines Angular-Chat-Interfaces geht – auch wenn der Nutzer nur "Chat-Oberfläche", "Chatbot-UI", "Nachrichtenliste", "Eingabefeld", "Backend-Anbindung" oder "LLM-Frontend" sagt und Angular nicht ausdrücklich erwähnt.
---

# Angular-Frontend für eine LLM-Chat-Anwendung

Dieser Skill beschreibt, wie ein Chat-Frontend für beliebige Sprachmodelle mit **Angular** und **TypeScript** gebaut wird. Er gilt für neue Projekte und für Erweiterungen bestehender Codebasen.

## Grundprinzipien

1. **Modernes Angular**: Standalone Components (keine NgModules), Signals für Zustand, neue Control-Flow-Syntax (`@if`, `@for`, `@switch`), `inject()` statt Konstruktor-Injection, `ChangeDetectionStrategy.OnPush` überall.
2. **Striktes TypeScript**: `"strict": true`, keine `any`. Unklare Daten (API-Antworten) werden als `unknown` eingelesen und validiert.
3. **Eine Backend-Schnittstelle**: Die UI kennt kein konkretes Modell und keinen Anbieter. Prompts gehen über eine einzige REST-Schnittstelle des Backends (siehe "Backend-Schnittstelle (REST)").
4. **Mobile-first**: Layout zuerst für schmale Viewports entwerfen (Kopfbereich, großer Nachrichtenbereich, unten Eingabefeld mit Buttons), dann für Tablet/Desktop erweitern.
5. **Keine Geheimnisse im Frontend**: API-Schlüssel gehören ausschließlich ins Backend. Das Frontend spricht nur mit dem eigenen Backend.

## Empfohlene Projektstruktur

```
src/app/
├── core/                    # Singletons, app-weit
│   ├── api/                 # HTTP-Client (ChatApiService), Interceptors
│   ├── config/              # Runtime-Konfiguration, InjectionTokens
│   └── error/               # globaler ErrorHandler, Fehlermodelle
├── features/
│   └── chat/
│       ├── data-access/     # ChatStore (Signals), ChatApiService, Mapper
│       ├── ui/              # dumme Presentational Components
│       │   ├── message-list/
│       │   ├── message-bubble/
│       │   ├── message-input/
│       │   ├── markdown-view/
│       │   └── model-selector/        # optional, nur falls vom Backend unterstützt
│       ├── feature/         # Smart Components / Container, Routing
│       └── models/          # Interfaces, Typen, Zod-Schemas
├── shared/                  # wiederverwendbare Pipes, Direktiven, Utils
└── styles/                  # Design Tokens, globale Styles
```

Regeln: `ui` kennt keine Services außer rein darstellenden. `feature` verbindet Store und `ui`. `data-access` kennt kein DOM. Abhängigkeiten zeigen nur von außen nach innen (feature → data-access/ui → models).

## Datenmodell (Mindestumfang)

```ts
export type Role = 'user' | 'assistant' | 'system';
export type MessageStatus = 'pending' | 'complete' | 'error' | 'aborted';

export interface ChatMessage {
  readonly id: string;
  readonly role: Role;
  content: string;           // bei 'pending' noch leer
  status: MessageStatus;
  createdAt: number;
  modelId?: string;
  error?: ChatError;
}

export interface Conversation {
  readonly id: string;
  title: string;
  messages: ChatMessage[];
  modelId: string;
  updatedAt: number;
}
```

Der Zustand `pending` betrifft nur die jeweils letzte Assistenten-Nachricht.

## State-Management mit Signals

Ein `ChatStore` (Injectable, `providedIn: 'root'` oder pro Feature) hält den Zustand:

```ts
@Injectable({ providedIn: 'root' })
export class ChatStore {
  private readonly api = inject(ChatApiService);

  readonly conversations = signal<Conversation[]>([]);
  readonly activeId = signal<string | null>(null);
  readonly isLoading = signal(false);

  readonly active = computed(() =>
    this.conversations().find(c => c.id === this.activeId()) ?? null);
  readonly canSend = computed(() => !this.isLoading() && !!this.active());

  private request?: Subscription;

  send(text: string): void { /* siehe "Ablauf beim Senden" */ }
  stop(): void { this.request?.unsubscribe(); }
}
```

- Zustand nur über Methoden des Stores ändern, nach außen nur `readonly`/`asReadonly()` anbieten.
- Abgeleitete Werte mit `computed`, Seiteneffekte mit `effect` (sparsam).
- Für größere Projekte ist NgRx SignalStore eine gute Option; das Prinzip bleibt gleich.

## Backend-Schnittstelle (REST)

Das Frontend spricht **nicht** direkt mit Sprachmodellen. Die gesamte Kommunikation mit dem Modell läuft über das Backend; das Frontend nutzt dafür **genau eine REST-Schnittstelle**, über die der Prompt gesendet und die Antwort empfangen wird. Anbieteranbindung, Modellwahl, API-Schlüssel und Prompt-Verarbeitung liegen vollständig im Backend.

Der Vertrag (Pfad, Felder) wird mit dem Backend-Team abgestimmt und als TypeScript-Typen im Frontend festgehalten. Beispiel, Pfad und Felder sind Platzhalter:

```ts
export interface ChatRequest {
  conversationId: string;
  prompt: string;                 // aktuelle Nutzereingabe
  history?: Pick<ChatMessage, 'role' | 'content'>[]; // nur falls das Backend den Verlauf nicht selbst hält
}

export interface ChatResponse {
  messageId: string;
  content: string;                // Antwort des Modells (Markdown)
  usage?: { inputTokens: number; outputTokens: number };
}
```

Ein einziger, typisierter Service kapselt den Zugriff:

```ts
@Injectable({ providedIn: 'root' })
export class ChatApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL); // InjectionToken, aus Runtime-Konfiguration

  sendPrompt(req: ChatRequest): Observable<ChatResponse> {
    return this.http
      .post<unknown>(`${this.baseUrl}/chat`, req)
      .pipe(
        map(parseChatResponse),      // Laufzeitvalidierung (z. B. Zod), kein blindes Casten
        timeout(60_000),             // Modellantworten können dauern
      );
  }
}
```

- **Austauschbar**: `ChatApiService` über `InjectionToken`/abstrakte Klasse bereitstellen, damit Tests und lokale Entwicklung eine Fake- oder Mock-Implementierung nutzen können.
- **Abbrechen**: Ein Abo auf das Observable zu beenden (`unsubscribe`, `takeUntil`, `switchMap`) bricht den HTTP-Request ab. Der "Stopp"-Button nutzt genau das; die Nutzernachricht bleibt, die Antwort erhält den Status `aborted`.
- **Auth und Fehler** laufen über HTTP-Interceptors (Token, Korrelations-ID, globale Fehlerabbildung auf `ChatError`).
- **Keine Modell-Logik im Frontend**: Kein Wissen über Anbieter, Modellnamen oder Kontextlängen hartkodieren. Falls das Backend eine Modellwahl unterstützt, ist sie nur ein optionales Feld im Request.

### Ablauf beim Senden

1. Nutzernachricht sofort im Store anhängen (`status: 'complete'`).
2. Platzhalter-Nachricht des Assistenten mit `status: 'pending'` anlegen und Ladeindikator zeigen ("Antwort wird erstellt …").
3. `sendPrompt()` aufrufen. Bei Erfolg den Platzhalter mit `content` füllen (`complete`), bei Fehler `error` mit Option "Erneut versuchen" setzen.
4. Während `pending` Senden sperren (oder Warteschlange definieren) und Stopp-Button anbieten.

```ts
send(text: string): void {
  this.appendUserMessage(text);
  const placeholder = this.appendAssistantPlaceholder(); // status: 'pending'
  this.isLoading.set(true);

  this.request = this.api
    .sendPrompt({ conversationId: this.activeId()!, prompt: text })
    .pipe(finalize(() => this.isLoading.set(false)))
    .subscribe({
      next: r => this.complete(placeholder.id, r.content),
      error: (e: unknown) => this.fail(placeholder.id, toChatError(e)),
    });
}

stop(): void {
  this.request?.unsubscribe();
  this.markAborted();
}
```

- **Wiederholen/Regenerieren**: letzte Assistenten-Nachricht verwerfen und denselben Request erneut senden.
- **Doppelte Sendungen vermeiden**: Button deaktivieren und im Store gegen mehrfaches `send()` absichern.

### Spätere Erweiterung: Streaming

Bietet das Backend später eine Streaming-Variante an (SSE oder Chunked Response), bleibt der Rest der Anwendung unverändert: Nur `ChatApiService` bekommt eine zusätzliche Methode (z. B. per `fetch` + `ReadableStream`), und Deltas werden gebündelt, höchstens einmal pro Animationsframe, in die Nachricht geschrieben. Dafür den Status `streaming` im Datenmodell ergänzen. Solange das Backend nur eine einzelne Antwort liefert, wird kein Streaming gebaut.

## Rendering der Nachrichten

- **Markdown**: Modellantworten sind Markdown. Rendern mit einer geprüften Bibliothek (z. B. `marked` oder `markdown-it`) und **immer sanitizen** (z. B. DOMPurify). Niemals ungeprüftes HTML per `[innerHTML]` oder `bypassSecurityTrust*` einbinden – Modellausgaben sind nicht vertrauenswürdig.
- **Rendering einmalig**: Die Antwort kommt komplett an und wird einmal gerendert; Parsing in einer `computed`-Eigenschaft oder Pipe, damit nicht bei jeder Change Detection neu geparst wird.
- **Code-Blöcke**: Syntax-Highlighting (z. B. `shiki` oder `highlight.js`, lazy geladen), Button "Kopieren", Sprache anzeigen.
- **Links**: `rel="noopener noreferrer"` und `target="_blank"`.
- **Listenperformance**: `@for` mit `track message.id`. Bei langen Verläufen `@angular/cdk/scrolling` (Virtual Scroll) erwägen.

## Chat-UX-Details

- **Auto-Scroll**: Nur automatisch nach unten scrollen, solange der Nutzer am Ende ist; sobald er nach oben scrollt, pausieren und einen Button "Zu neuesten Nachrichten" anzeigen.
- **Eingabefeld**: `textarea` mit automatischer Höhe; `Enter` sendet, `Shift+Enter` Zeilenumbruch (auf Mobilgeräten Enter = Zeilenumbruch, Senden per Button). Solange eine Antwort aussteht, Senden-Button durch Stopp-Button ersetzen.
- **Zustände**: Ladeindikator, solange die Antwort aussteht, sichtbarer Fehlerzustand mit "Erneut versuchen", Leerzustand mit Beispielvorschlägen.
- **Verlauf**: Konversationen anlegen, umbenennen, löschen; Titel automatisch aus der ersten Nutzernachricht ableiten. Persistenz im Backend, sofern es Verläufe speichert; sonst clientseitig (IndexedDB).
- **Modellwahl**: nur anbieten, wenn die Backend-Schnittstelle sie unterstützt.
- **Aktionen pro Nachricht**: Kopieren, Neu generieren, ggf. Feedback (👍/👎).

## Fehlerbehandlung

- Einheitliches `ChatError` (`code`, `message`, `retryable`) – HTTP-Fehler, Timeouts, Netzabbrüche, Rate Limits (429), Kontextlänge überschritten und Inhaltsfilter getrennt behandeln und verständlich anzeigen.
- HTTP-Interceptor für Auth-Token, Korrelations-IDs und globale Fehler. Lange Antwortzeiten (Timeout, Hinweis nach einigen Sekunden) einplanen.
- Globaler `ErrorHandler` loggt, ohne Nutzerinhalte unnötig zu übertragen.

## Design und Theming

- Farben, Abstände, Radien und Typografie als **Design Tokens** in CSS Custom Properties definieren (`--color-primary`, `--color-surface`, `--radius-bubble` …). Komponenten verwenden ausschließlich Tokens, nie feste Farbwerte.
- Vorgaben des Corporate Designs (Logo, Farbpalette) werden nur an einer Stelle (Token-Datei) eingepflegt, damit ein späterer Wechsel des Designs keine Komponentenänderungen erfordert.
- Hell/Dunkel über `prefers-color-scheme` plus manuelle Umschaltung.
- Kontraste mindestens WCAG AA – besonders bei farbigen Chat-Bubbles und Verlaufshintergründen prüfen.
- UI-Bibliothek optional (Angular Material/CDK, PrimeNG, Tailwind); das CDK (Overlay, A11y, Scrolling) ist auch ohne Material nützlich.

## Barrierefreiheit

- Nachrichtenliste als `role="log"` mit `aria-live="polite"`; neue Antworten erst bei `complete` ansagen, den Ladezustand separat (z. B. visuell versteckter Live-Bereich: "Antwort wird erstellt").
- Alle Buttons mit `aria-label`, sichtbarer Fokus, vollständige Tastaturbedienung.
- `prefers-reduced-motion` respektieren (Lade-Animationen, Scroll-Effekte).
- Touch-Ziele mindestens 44 × 44 px.

## Internationalisierung

Texte nicht hartkodieren: Angular i18n oder `@jsverse/transloco`. Datums-/Zahlenformate über `Intl`/Angular-Pipes. Layout für unterschiedlich lange Texte und RTL vorbereiten.

## Sicherheit

- Modellausgabe immer sanitizen (siehe Rendering); Nutzereingaben nie als HTML interpretieren.
- Content Security Policy streng halten; Bibliotheken nur aus dem eigenen Bundle.
- Tokens nicht in `localStorage`, wenn vermeidbar (HttpOnly-Cookies bevorzugen).
- Datei-Uploads (falls vorhanden): Typ und Größe clientseitig prüfen, serverseitig erneut validieren.
- Keine sensiblen Inhalte in Logs oder Analytics.

## Performance

- Lazy Loading der Routen und schwerer Teile (Markdown-Highlighter, Einstellungsseiten) per `loadComponent` / `@defer`.
- `NgOptimizedImage` für Bilder, `track` in jeder Schleife, keine Funktionsaufrufe in Templates (stattdessen `computed`/Pipes).
- Bundle-Budgets in `angular.json` setzen und in der CI prüfen.

## Qualitätssicherung

| Ebene | Werkzeug | Fokus |
|---|---|---|
| Unit | Vitest oder Jest | Store-Logik, Antwort-Validierung, Mapper |
| Komponenten | Angular Testing Library | Nachrichtenliste, Eingabe, Fehlerzustände |
| E2E | Playwright | Senden, Warten, Abbrechen, Fehler/Retry |
| A11y | axe-core / Playwright | automatische Prüfung kritischer Ansichten |
| Statisch | ESLint (`angular-eslint`), Prettier | Stil, Template-Regeln |

- Das Backend im Test mit `HttpTestingController` oder einem **Fake-`ChatApiService`** ersetzen (verzögerte Antwort, Fehler, Timeout, Abbruch).
- Pflicht-Testfälle: Abbruch während `pending`, Netzfehler, Timeout, leere oder ungültige Antwort, sehr langer Verlauf, Markdown mit Sonderfällen (Codeblöcke, HTML-Einschübe).

## Arbeitsablauf für Claude

Wenn dieser Skill verwendet wird:

1. **Kontext klären**: Angular-Version, vorhandene UI-Bibliothek, Vertrag der Backend-Schnittstelle (Pfad, Request/Response, Fehlercodes, ob der Verlauf im Backend liegt) und Design-Vorgaben erfragen oder aus dem Projekt ableiten, bevor Code geschrieben wird.
2. **Dünne Vertikalen bauen**: zuerst Store + Fake-API + Nachrichtenliste + Eingabe, dann echte REST-Anbindung, dann Markdown, dann Verlauf.
3. **Konventionen einhalten**: Standalone, Signals, OnPush, strikte Typen, Tokens statt fester Farben.
4. **Code liefern, der lauffähig ist**: vollständige Dateien mit Pfad im Projekt angeben, Imports nicht weglassen, `ng`-Befehle zum Generieren nennen (z. B. `ng generate component features/chat/ui/message-bubble --standalone`).
5. **Entscheidungen begründen**: Bei Alternativen (z. B. SignalStore vs. eigener Store, Verlauf im Frontend vs. Backend) kurz Vor- und Nachteile nennen.
6. **Prüfen**: Fehlerfälle, Abbruch, Barrierefreiheit und Sanitizing explizit mitdenken und nicht erst auf Nachfrage ergänzen.

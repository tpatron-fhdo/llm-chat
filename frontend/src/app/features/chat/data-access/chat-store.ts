import { Injectable, computed, inject, signal } from '@angular/core';
import { ChatApi } from '../../../core/api/chat-api';
import { type ChatError, toChatError } from '../../../core/error/chat-error';
import type { ChatMessage, ConversationSummary, MessageStatus, Role, StreamEvent } from '../models/chat.models';

type StreamSource = (signal: AbortSignal) => AsyncIterable<StreamEvent>;

/**
 * Zustand der Chat-Oberfläche. Das Backend hält den Verlauf; der Store lädt, zeigt an und schickt nur neue Nachrichten.
 * Antworten werden gestreamt; Textstücke werden höchstens einmal pro Animationsframe in den Zustand geschrieben.
 */
@Injectable({ providedIn: 'root' })
export class ChatStore {
  private readonly api = inject(ChatApi);

  readonly conversations = signal<readonly ConversationSummary[]>([]);
  /** `null` = neue Unterhaltung, die erst beim ersten Senden angelegt wird. */
  readonly activeId = signal<string | null>(null);
  readonly messages = signal<readonly ChatMessage[]>([]);
  readonly isStreaming = signal(false);
  readonly loadingMessages = signal(false);
  /** Fehler, die nicht zu einer einzelnen Nachricht gehören (Laden, Anlegen, Löschen …). */
  readonly error = signal<ChatError | null>(null);

  readonly activeConversation = computed(() => this.conversations().find((c) => c.id === this.activeId()) ?? null);

  private abort?: AbortController;
  private pendingText = '';
  private pendingTarget = '';
  private frame: number | ReturnType<typeof setTimeout> | null = null;

  async loadConversations(): Promise<void> {
    try {
      this.conversations.set(await this.api.listConversations());
    } catch (e) {
      this.error.set(toChatError(e));
    }
  }

  startNew(): void {
    this.stop();
    this.activeId.set(null);
    this.messages.set([]);
    this.error.set(null);
  }

  async open(id: string): Promise<void> {
    if (this.activeId() === id && (this.messages().length > 0 || this.isStreaming())) {
      return; // bereits aktiv und geladen (z. B. direkt nach dem Anlegen beim ersten Senden)
    }
    this.stop();
    this.activeId.set(id);
    this.messages.set([]);
    this.error.set(null);
    this.loadingMessages.set(true);
    try {
      const list = await this.api.getMessages(id);
      if (this.activeId() === id) {
        this.messages.set(list);
      }
    } catch (e) {
      if (this.activeId() === id) {
        this.activeId.set(null);
        this.error.set(toChatError(e));
      }
    } finally {
      this.loadingMessages.set(false);
    }
  }

  /**
   * Sendet eine Nachricht. Gibt es noch keine Unterhaltung, wird sie zuerst angelegt;
   * `onCreated` meldet die neue ID (z. B. für die Navigation).
   */
  async send(text: string, onCreated?: (id: string) => void): Promise<void> {
    const content = text.trim();
    if (!content || this.isStreaming()) {
      return;
    }
    this.error.set(null);

    let id = this.activeId();
    if (id === null) {
      try {
        const created = await this.api.createConversation();
        id = created.id;
        this.conversations.update((list) => [created, ...list]);
        this.activeId.set(id);
        onCreated?.(id);
      } catch (e) {
        this.error.set(toChatError(e));
        return;
      }
    }

    const botId = this.appendExchange(content);
    const conversationId = id;
    await this.run(botId, (signal) => this.api.stream(conversationId, content, signal));
  }

  /** Letzte Antwort neu erzeugen; dient auch als "Erneut versuchen" nach einem Fehler. */
  async regenerate(): Promise<void> {
    const id = this.activeId();
    if (id === null || this.isStreaming()) {
      return;
    }
    const list = this.messages();
    const last = list.at(-1);
    if (!last) {
      return;
    }
    this.error.set(null);
    const base = last.role === 'ASSISTANT' ? list.slice(0, -1) : list;
    const bot = this.local('ASSISTANT', '', 'PENDING');
    this.messages.set([...base, bot]);
    await this.run(bot.id, (signal) => this.api.regenerate(id, signal));
  }

  /** Bricht die laufende Antwort ab; der bisherige Text bleibt erhalten. */
  stop(): void {
    this.abort?.abort();
  }

  async rename(id: string, title: string): Promise<void> {
    try {
      const updated = await this.api.rename(id, title);
      this.conversations.update((list) => list.map((c) => (c.id === id ? updated : c)));
    } catch (e) {
      this.error.set(toChatError(e));
    }
  }

  /** Löscht eine Unterhaltung. Gibt `true` zurück, wenn es die aktive war (der Aufrufer navigiert dann weg). */
  async remove(id: string): Promise<boolean> {
    const wasActive = this.activeId() === id;
    try {
      await this.api.remove(id);
    } catch (e) {
      this.error.set(toChatError(e));
      return false;
    }
    this.conversations.update((list) => list.filter((c) => c.id !== id));
    if (wasActive) {
      this.startNew();
    }
    return wasActive;
  }

  dismissError(): void {
    this.error.set(null);
  }

  // ---------------------------------------------------------------- intern

  private async run(botId: string, source: StreamSource): Promise<void> {
    const controller = new AbortController();
    this.abort = controller;
    this.isStreaming.set(true);
    let finished = false;
    try {
      for await (const ev of source(controller.signal)) {
        if (ev.type === 'delta') {
          this.pushDelta(botId, ev.text);
        } else if (ev.type === 'done') {
          this.flush();
          this.patch(botId, { status: 'COMPLETE' });
          finished = true;
        } else {
          this.flush();
          this.patch(botId, {
            status: 'ERROR',
            error: { code: ev.code, message: ev.message, retryable: true },
          });
          finished = true;
        }
      }
      if (!finished) {
        throw new Error('Stream ohne Abschluss beendet');
      }
    } catch (e) {
      this.flush();
      if (controller.signal.aborted) {
        this.patch(botId, { status: 'ABORTED' });
      } else {
        this.patch(botId, { status: 'ERROR', error: toChatError(e) });
      }
    } finally {
      this.flush();
      this.isStreaming.set(false);
      void this.loadConversations(); // Titel und Reihenfolge haben sich möglicherweise geändert
    }
  }

  private appendExchange(content: string): string {
    const user = this.local('USER', content, 'COMPLETE');
    const bot = this.local('ASSISTANT', '', 'PENDING');
    this.messages.update((list) => [...list, user, bot]);
    return bot.id;
  }

  private local(role: Role, content: string, status: MessageStatus): ChatMessage {
    return { id: crypto.randomUUID(), role, content, status, createdAt: new Date().toISOString() };
  }

  private patch(id: string, changes: Partial<ChatMessage>): void {
    this.messages.update((list) => list.map((m) => (m.id === id ? { ...m, ...changes } : m)));
  }

  private pushDelta(id: string, text: string): void {
    this.pendingTarget = id;
    this.pendingText += text;
    if (this.frame === null) {
      const schedule: (cb: () => void) => number | ReturnType<typeof setTimeout> =
        typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (cb) => setTimeout(cb, 16);
      this.frame = schedule(() => {
        this.frame = null;
        this.flush();
      });
    }
  }

  /** Schreibt gepufferten Text sofort in die Nachricht. */
  private flush(): void {
    if (this.frame !== null) {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this.frame as number);
      }
      clearTimeout(this.frame as ReturnType<typeof setTimeout>);
      this.frame = null;
    }
    const text = this.pendingText;
    if (!text) {
      return;
    }
    const id = this.pendingTarget;
    this.pendingText = '';
    this.messages.update((list) =>
      list.map((m) => (m.id === id ? { ...m, content: m.content + text, status: 'STREAMING' as const } : m)),
    );
  }
}

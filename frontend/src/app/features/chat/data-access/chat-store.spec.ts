import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatApi } from '../../../core/api/chat-api';
import { ChatApiError } from '../../../core/error/chat-error';
import type { ChatMessage, ConversationSummary, StreamEvent } from '../models/chat.models';
import { ChatStore } from './chat-store';

const CONV: ConversationSummary = { id: 'c1', title: 'Neue Konversation', updatedAt: '2026-12-11T10:00:00Z' };

class FakeApi extends ChatApi {
  conversations: ConversationSummary[] = [];
  history: ChatMessage[] = [];
  sent: string[] = [];
  regenerated = 0;
  script: (signal: AbortSignal) => AsyncIterable<StreamEvent> = () => events({ type: 'done', messageId: 'm' });
  createError?: Error;

  async listConversations() { return this.conversations; }
  async createConversation() {
    if (this.createError) { throw this.createError; }
    return CONV;
  }
  async getMessages() { return this.history; }
  async rename(id: string, title: string) { return { ...CONV, id, title }; }
  async remove() { /* ok */ }
  stream(_id: string, content: string, signal: AbortSignal) {
    this.sent.push(content);
    return this.script(signal);
  }
  regenerate(_id: string, signal: AbortSignal) {
    this.regenerated++;
    return this.script(signal);
  }
}

async function* events(...list: StreamEvent[]): AsyncGenerator<StreamEvent> {
  for (const e of list) {
    yield e;
  }
}

describe('ChatStore', () => {
  let api: FakeApi;
  let store: ChatStore;

  beforeEach(() => {
    api = new FakeApi();
    TestBed.configureTestingModule({ providers: [{ provide: ChatApi, useValue: api }] });
    store = TestBed.inject(ChatStore);
  });

  it('legt beim ersten Senden eine Unterhaltung an und meldet die ID', async () => {
    const created = vi.fn();
    api.script = () => events({ type: 'delta', text: 'Hallo' }, { type: 'delta', text: ' Welt' }, { type: 'done', messageId: 'm1' });

    await store.send('  Hi  ', created);

    expect(created).toHaveBeenCalledWith('c1');
    expect(store.activeId()).toBe('c1');
    expect(api.sent).toEqual(['Hi']);
    const [user, bot] = store.messages();
    expect(user).toMatchObject({ role: 'USER', content: 'Hi', status: 'COMPLETE' });
    expect(bot).toMatchObject({ role: 'ASSISTANT', content: 'Hallo Welt', status: 'COMPLETE' });
    expect(store.isStreaming()).toBe(false);
  });

  it('sendet Folgefragen in derselben Unterhaltung ohne neue anzulegen', async () => {
    const create = vi.spyOn(api, 'createConversation');
    await store.send('Erste Frage');
    await store.send('Folgefrage');

    expect(create).toHaveBeenCalledTimes(1);
    expect(api.sent).toEqual(['Erste Frage', 'Folgefrage']);
    expect(store.messages()).toHaveLength(4);
  });

  it('ignoriert leere Eingaben und Senden während einer laufenden Antwort', async () => {
    await store.send('   ');
    expect(api.sent).toEqual([]);

    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    api.script = async function* () { await gate; yield { type: 'done', messageId: 'm' } as const; };
    const first = store.send('Frage');
    await vi.waitFor(() => expect(store.isStreaming()).toBe(true));
    await store.send('Zweite');
    expect(api.sent).toEqual(['Frage']);
    release();
    await first;
  });

  it('behält bei Abbruch den bisherigen Text und markiert die Antwort als abgebrochen', async () => {
    api.script = async function* (signal) {
      yield { type: 'delta', text: 'Teil' } as const;
      await new Promise<void>((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('abort', 'AbortError'))));
    };

    const sending = store.send('Frage');
    await vi.waitFor(() => expect(store.messages().at(-1)?.content).toBe('Teil'));
    store.stop();
    await sending;

    expect(store.messages().at(-1)).toMatchObject({ content: 'Teil', status: 'ABORTED' });
    expect(store.isStreaming()).toBe(false);
  });

  it('zeigt Fehler-Ereignisse an der Antwort und erlaubt "Erneut versuchen" über regenerate', async () => {
    api.script = () => events({ type: 'error', code: 'MODEL_ERROR', message: 'kaputt' });
    await store.send('Frage');
    expect(store.messages().at(-1)).toMatchObject({ status: 'ERROR', error: { message: 'kaputt' } });

    api.script = () => events({ type: 'delta', text: 'Jetzt klappt es' }, { type: 'done', messageId: 'm2' });
    await store.regenerate();

    expect(api.regenerated).toBe(1);
    expect(store.messages()).toHaveLength(2);
    expect(store.messages().at(-1)).toMatchObject({ content: 'Jetzt klappt es', status: 'COMPLETE' });
  });

  it('behandelt HTTP-Fehler vor dem Stream (z. B. 409) als Fehler der Antwort', async () => {
    api.script = () => {
      throw new ChatApiError({ code: 'BUSY', message: 'läuft schon', retryable: true, status: 409 });
    };
    await store.send('Frage');
    expect(store.messages().at(-1)).toMatchObject({ status: 'ERROR', error: { code: 'BUSY' } });
  });

  it('wertet einen Stream ohne Abschluss als Fehler', async () => {
    api.script = () => events({ type: 'delta', text: 'halb' });
    await store.send('Frage');
    expect(store.messages().at(-1)).toMatchObject({ content: 'halb', status: 'ERROR' });
  });

  it('meldet einen Fehler, wenn das Anlegen scheitert, und sendet nichts', async () => {
    api.createError = new ChatApiError({ code: 'NETWORK', message: 'offline', retryable: true });
    await store.send('Frage');
    expect(store.error()?.message).toBe('offline');
    expect(api.sent).toEqual([]);
  });

  it('lädt den Verlauf beim Öffnen und lädt nicht erneut, wenn die Unterhaltung schon aktiv ist', async () => {
    api.history = [{ id: 'a', role: 'USER', content: 'Frage', status: 'COMPLETE', createdAt: '2026-12-11T10:00:00Z' }];
    const get = vi.spyOn(api, 'getMessages');

    await store.open('c9');
    await store.open('c9');

    expect(store.messages()).toEqual(api.history);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('benennt um und löscht; Löschen der aktiven Unterhaltung setzt auf neu zurück', async () => {
    api.conversations = [CONV];
    await store.loadConversations();
    await store.open('c1');

    await store.rename('c1', 'Neuer Titel');
    expect(store.conversations()[0].title).toBe('Neuer Titel');

    expect(await store.remove('c1')).toBe(true);
    expect(store.conversations()).toEqual([]);
    expect(store.activeId()).toBeNull();
  });
});

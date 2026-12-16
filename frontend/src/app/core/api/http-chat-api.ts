import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../config/api-config';
import { ChatApiError, NETWORK_ERROR, errorFromStatus } from '../error/chat-error';
import type { ChatMessage, ConversationSummary, StreamEvent } from '../../features/chat/models/chat.models';
import { ChatApi } from './chat-api';
import { parseConversation, parseList, parseMessage } from './mappers';
import { readEvents } from './sse';

@Injectable()
export class HttpChatApi extends ChatApi {
  private readonly http = inject(HttpClient);
  private readonly base = `http://localhost:8080${inject(API_BASE_URL)}/v1/conversations`;

  async listConversations(): Promise<ConversationSummary[]> {
    console.log(`URL in http-chat-api/listConversations: ${this.base}`);
    return parseList(await firstValueFrom(this.http.get<unknown>(this.base)), parseConversation);
  }

  async createConversation(): Promise<ConversationSummary> {
    console.log(`URL in http-chat-api/creatConversation: ${this.base}`);
    return parseConversation(await firstValueFrom(this.http.post<unknown>(this.base, {})));
  }

  async getMessages(conversationId: string): Promise<ChatMessage[]> {
    console.log(`URL in http-chat-api/getMessages: ${this.base}`);
    const raw = await firstValueFrom(this.http.get<unknown>(`${this.base}/${conversationId}/messages`));
    return parseList(raw, parseMessage);
  }

  async rename(conversationId: string, title: string): Promise<ConversationSummary> {
    return parseConversation(await firstValueFrom(this.http.patch<unknown>(`${this.base}/${conversationId}`, { title })));
  }

  async remove(conversationId: string): Promise<void> {
    await firstValueFrom(this.http.delete<void>(`${this.base}/${conversationId}`));
  }

  stream(conversationId: string, content: string, signal: AbortSignal): AsyncIterable<StreamEvent> {
    console.log(`URL in stream: ${this.base}/${conversationId}/messages/stream`);
    return this.open(`${this.base}/${conversationId}/messages/stream`, { content }, signal);
  }

  regenerate(conversationId: string, signal: AbortSignal): AsyncIterable<StreamEvent> {
    console.log(`URL in regenerate: ${this.base}/${conversationId}/messages/stream`);
    return this.open(`${this.base}/${conversationId}/messages/regenerate/stream`, undefined, signal);
  }

  /** SSE per fetch, weil EventSource kein POST kann. Accept enthält JSON, damit Fehlerantworten (ProblemDetail) möglich sind. */
  private async *open(url: string, body: unknown, signal: AbortSignal): AsyncGenerator<StreamEvent> {
    console.error(`URL in open: ${url}`);
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream, application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
      });
    } catch (e) {
      if (signal.aborted) {
        throw e;
      }
      throw new ChatApiError(NETWORK_ERROR);
    }

    if (!response.ok) {
      let detail: string | undefined;
      try {
        const problem: unknown = await response.json();
        if (typeof problem === 'object' && problem !== null && 'detail' in problem && typeof problem.detail === 'string') {
          detail = problem.detail;
        }
      } catch {
        // kein JSON-Body, Standardmeldung genügt
      }
      throw new ChatApiError(errorFromStatus(response.status, detail));
    }
    if (!response.body) {
      throw new ChatApiError(NETWORK_ERROR);
    }
    yield* readEvents(response.body);
  }
}

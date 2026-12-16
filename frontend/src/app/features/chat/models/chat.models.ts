import type { ChatError } from '../../../core/error/chat-error';

export type Role = 'USER' | 'ASSISTANT' | 'SYSTEM';

/** COMPLETE, ABORTED und ERROR kennt auch das Backend; PENDING und STREAMING gibt es nur im Frontend. */
export type MessageStatus = 'PENDING' | 'STREAMING' | 'COMPLETE' | 'ABORTED' | 'ERROR';

export interface ChatMessage {
  /** Lokal stabil (auch während des Streamings), damit die Darstellung nicht neu aufgebaut wird. */
  readonly id: string;
  readonly role: Role;
  readonly content: string;
  readonly status: MessageStatus;
  readonly createdAt: string;
  readonly error?: ChatError;
}

export interface ConversationSummary {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: string;
}

/** Ereignisse des SSE-Streams des Backends (siehe Backend: delta, done, error). */
export type StreamEvent =
  | { readonly type: 'delta'; readonly text: string }
  | { readonly type: 'done'; readonly messageId: string }
  | { readonly type: 'error'; readonly code: string; readonly message: string };

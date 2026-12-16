import type { ChatMessage, ConversationSummary, StreamEvent } from '../../features/chat/models/chat.models';

/** Schnittstelle zum Backend. Austauschbar, damit Tests und Entwicklung einen Fake nutzen können. */
export abstract class ChatApi {
  abstract listConversations(): Promise<ConversationSummary[]>;
  abstract createConversation(): Promise<ConversationSummary>;
  abstract getMessages(conversationId: string): Promise<ChatMessage[]>;
  abstract rename(conversationId: string, title: string): Promise<ConversationSummary>;
  abstract remove(conversationId: string): Promise<void>;
  /** Neue Nachricht senden; die Antwort kommt als Stream. Abbruch über das Signal. */
  abstract stream(conversationId: string, content: string, signal: AbortSignal): AsyncIterable<StreamEvent>;
  /** Letzte Antwort neu erzeugen (auch als "Erneut versuchen"). */
  abstract regenerate(conversationId: string, signal: AbortSignal): AsyncIterable<StreamEvent>;
}

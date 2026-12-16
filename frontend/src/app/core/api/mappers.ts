import type { ChatMessage, ConversationSummary, MessageStatus, Role } from '../../features/chat/models/chat.models';

function asRecord(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) {
    throw new Error(`Ungültige Antwort des Servers: ${what}`);
  }
  return { ...value };
}

function str(o: Record<string, unknown>, key: string): string {
  const v = o[key];
  if (typeof v !== 'string') {
    throw new Error(`Ungültige Antwort des Servers: Feld "${key}"`);
  }
  return v;
}

const ROLES: readonly string[] = ['USER', 'ASSISTANT', 'SYSTEM'];
const STATUSES: readonly string[] = ['COMPLETE', 'ABORTED', 'ERROR'];

export function parseConversation(raw: unknown): ConversationSummary {
  const o = asRecord(raw, 'Unterhaltung');
  return { id: str(o, 'id'), title: str(o, 'title'), updatedAt: str(o, 'updatedAt') };
}

export function parseMessage(raw: unknown): ChatMessage {
  const o = asRecord(raw, 'Nachricht');
  const role = str(o, 'role');
  const status = str(o, 'status');
  if (!ROLES.includes(role) || !STATUSES.includes(status)) {
    throw new Error('Ungültige Antwort des Servers: Rolle oder Status');
  }
  return {
    id: str(o, 'id'),
    role: role as Role,
    content: str(o, 'content'),
    status: status as MessageStatus,
    createdAt: str(o, 'createdAt'),
  };
}

export function parseList<T>(raw: unknown, item: (value: unknown) => T): T[] {
  if (!Array.isArray(raw)) {
    throw new Error('Ungültige Antwort des Servers: Liste erwartet');
  }
  return raw.map(item);
}

import { HttpErrorResponse } from '@angular/common/http';

export interface ChatError {
  readonly code: string;
  readonly message: string;
  readonly retryable: boolean;
  readonly status?: number;
}

/** Fehler der Backend-Schnittstelle, trägt bereits ein darstellbares ChatError. */
export class ChatApiError extends Error {
  constructor(readonly chatError: ChatError) {
    super(chatError.message);
    this.name = 'ChatApiError';
  }
}

/** Bildet HTTP-Status (und die `detail`-Meldung des Backends) auf eine verständliche Meldung ab. */
export function errorFromStatus(status: number, detail?: string): ChatError {
  switch (status) {
    case 400:
      return {
        code: 'BAD_REQUEST',
        message: detail || 'Die Nachricht ist ungültig oder zu lang.',
        retryable: false,
        status,
      };
    case 404:
      return { code: 'NOT_FOUND', message: 'Diese Unterhaltung gibt es nicht mehr.', retryable: false, status };
    case 409:
      return {
        code: 'BUSY',
        message: 'In dieser Unterhaltung wird gerade eine Antwort erstellt. Bitte kurz warten.',
        retryable: true,
        status,
      };
    case 502:
    case 503:
      return {
        code: 'MODEL_UNAVAILABLE',
        message: 'Das Sprachmodell ist nicht erreichbar. Bitte später erneut versuchen.',
        retryable: true,
        status,
      };
    default:
      return { code: 'HTTP_ERROR', message: 'Die Anfrage ist fehlgeschlagen.', retryable: true, status };
  }
}

export const NETWORK_ERROR: ChatError = {
  code: 'NETWORK',
  message: 'Die Verbindung wurde unterbrochen. Bitte erneut versuchen.',
  retryable: true,
};

export function toChatError(e: unknown): ChatError {
  if (e instanceof ChatApiError) {
    return e.chatError;
  }
  if (e instanceof HttpErrorResponse) {
    if (e.status === 0) {
      return NETWORK_ERROR;
    }
    const body: unknown = e.error;
    const detail =
      typeof body === 'object' && body !== null && 'detail' in body && typeof body.detail === 'string'
        ? body.detail
        : undefined;
    return errorFromStatus(e.status, detail);
  }
  return NETWORK_ERROR;
}

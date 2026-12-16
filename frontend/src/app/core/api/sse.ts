import type { StreamEvent } from '../../features/chat/models/chat.models';

export interface RawSseEvent {
  readonly event: string;
  readonly data: string;
}

/** Liest einen SSE-Block (durch Leerzeile getrennt). Kommentarzeilen (Heartbeat) werden ignoriert. */
export function parseSseBlock(block: string): RawSseEvent | null {
  let event = 'message';
  const data: string[] = [];
  for (const line of block.split('\n')) {
    if (line === '' || line.startsWith(':')) {
      continue;
    }
    const i = line.indexOf(':');
    const field = i === -1 ? line : line.slice(0, i);
    let value = i === -1 ? '' : line.slice(i + 1);
    if (value.startsWith(' ')) {
      value = value.slice(1); // genau ein führendes Leerzeichen entfernen (SSE-Spezifikation)
    }
    if (field === 'event') {
      event = value;
    } else if (field === 'data') {
      data.push(value);
    }
  }
  return data.length > 0 ? { event, data: data.join('\n') } : null;
}

/** Prüft und wandelt ein rohes SSE-Ereignis in ein StreamEvent (JSON-Nutzdaten, kein blindes Casten). */
export function toStreamEvent(raw: RawSseEvent): StreamEvent {
  const json: unknown = JSON.parse(raw.data);
  const o: Record<string, unknown> = typeof json === 'object' && json !== null ? { ...json } : {};
  switch (raw.event) {
    case 'delta':
      if (typeof o['text'] === 'string') {
        return { type: 'delta', text: o['text'] };
      }
      break;
    case 'done':
      return { type: 'done', messageId: typeof o['messageId'] === 'string' ? o['messageId'] : '' };
    case 'error':
      return {
        type: 'error',
        code: typeof o['code'] === 'string' ? o['code'] : 'MODEL_ERROR',
        message: typeof o['message'] === 'string' ? o['message'] : 'Die Antwort konnte nicht erzeugt werden.',
      };
  }
  throw new Error(`Unbekanntes oder ungültiges Stream-Ereignis: ${raw.event}`);
}

/** Liest einen SSE-Body und liefert die Ereignisse, auch wenn Blöcke über mehrere Chunks verteilt ankommen. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        const raw = parseSseBlock(block);
        if (raw) {
          yield toStreamEvent(raw);
        }
      }
    }
    const rest = parseSseBlock(buffer + decoder.decode());
    if (rest) {
      yield toStreamEvent(rest);
    }
  } finally {
    reader.releaseLock();
  }
}

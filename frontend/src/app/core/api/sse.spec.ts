import { describe, expect, it } from 'vitest';
import type { StreamEvent } from '../../features/chat/models/chat.models';
import { parseSseBlock, readEvents, toStreamEvent } from './sse';

function streamOf(...chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) {
        controller.enqueue(encoder.encode(c));
      }
      controller.close();
    },
  });
}

async function collect(body: ReadableStream<Uint8Array>): Promise<StreamEvent[]> {
  const out: StreamEvent[] = [];
  for await (const e of readEvents(body)) {
    out.push(e);
  }
  return out;
}

describe('parseSseBlock', () => {
  it('liest Event und Daten', () => {
    expect(parseSseBlock('event:delta\ndata:{"text":"Hi"}')).toEqual({ event: 'delta', data: '{"text":"Hi"}' });
  });

  it('entfernt genau ein führendes Leerzeichen nach dem Doppelpunkt', () => {
    expect(parseSseBlock('event: delta\ndata:  zwei')?.data).toBe(' zwei');
  });

  it('verbindet mehrere data-Zeilen mit Zeilenumbruch', () => {
    expect(parseSseBlock('data:a\ndata:b')?.data).toBe('a\nb');
  });

  it('ignoriert Kommentarzeilen (Heartbeat) und liefert null ohne Daten', () => {
    expect(parseSseBlock(': heartbeat')).toBeNull();
  });
});

describe('toStreamEvent', () => {
  it('wandelt delta, done und error um', () => {
    expect(toStreamEvent({ event: 'delta', data: '{"text":" Welt"}' })).toEqual({ type: 'delta', text: ' Welt' });
    expect(toStreamEvent({ event: 'done', data: '{"messageId":"m1"}' })).toEqual({ type: 'done', messageId: 'm1' });
    expect(toStreamEvent({ event: 'error', data: '{"code":"MODEL_ERROR","message":"kaputt"}' })).toEqual({
      type: 'error', code: 'MODEL_ERROR', message: 'kaputt',
    });
  });

  it('lehnt ungültige Ereignisse ab', () => {
    expect(() => toStreamEvent({ event: 'delta', data: '{}' })).toThrow();
    expect(() => toStreamEvent({ event: 'unbekannt', data: '{}' })).toThrow();
    expect(() => toStreamEvent({ event: 'delta', data: 'kein json' })).toThrow();
  });
});

describe('readEvents', () => {
  it('liest Ereignisse, auch wenn Blöcke über mehrere Chunks verteilt sind', async () => {
    const events = await collect(
      streamOf('event:delta\ndata:{"text":"Hal', 'lo"}\n\nevent:delta\r\ndata:{"text":" Welt"}\r\n\r\n', 'event:done\ndata:{"messageId":"x"}\n\n'),
    );
    expect(events).toEqual([
      { type: 'delta', text: 'Hallo' },
      { type: 'delta', text: ' Welt' },
      { type: 'done', messageId: 'x' },
    ]);
  });

  it('behält Leerzeichen am Anfang eines Tokens (JSON-Nutzdaten)', async () => {
    const events = await collect(streamOf('event:delta\ndata:{"text":" und"}\n\n'));
    expect(events).toEqual([{ type: 'delta', text: ' und' }]);
  });

  it('verarbeitet einen letzten Block ohne abschließende Leerzeile', async () => {
    const events = await collect(streamOf('event:done\ndata:{"messageId":"y"}'));
    expect(events).toEqual([{ type: 'done', messageId: 'y' }]);
  });
});

import { describe, expect, it } from 'vitest';
import { groupConversations } from './group-conversations';

const NOW = new Date(2026, 11, 11, 15, 0, 0); // 11.12.2026, 15:00 (lokale Zeit)
const c = (id: string, d: Date) => ({ id, title: id, updatedAt: d.toISOString() });

describe('groupConversations', () => {
  it('teilt in Heute, Letzte 7 Tage und Älter ein und lässt leere Gruppen weg', () => {
    const groups = groupConversations(
      [
        c('heute', new Date(2026, 11, 11, 9, 0)),
        c('gestern', new Date(2026, 11, 10, 20, 0)),
        c('alt', new Date(2026, 10, 1, 12, 0)),
      ],
      NOW,
    );
    expect(groups.map((g) => g.label)).toEqual(['Heute', 'Letzte 7 Tage', 'Älter']);
    expect(groups.map((g) => g.items.map((i) => i.id))).toEqual([['heute'], ['gestern'], ['alt']]);
  });

  it('liefert eine leere Liste ohne Unterhaltungen', () => {
    expect(groupConversations([], NOW)).toEqual([]);
  });
});

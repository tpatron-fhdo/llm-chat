import type { ConversationSummary } from '../models/chat.models';

export interface ConversationGroup {
  readonly label: string;
  readonly items: readonly ConversationSummary[];
}

const DAY = 24 * 60 * 60 * 1000;

/** Gruppiert nach "Heute", "Letzte 7 Tage" und "Älter". Erwartet eine bereits sortierte Liste (neueste zuerst). */
export function groupConversations(list: readonly ConversationSummary[], now = new Date()): ConversationGroup[] {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const today: ConversationSummary[] = [];
  const week: ConversationSummary[] = [];
  const older: ConversationSummary[] = [];

  for (const c of list) {
    const t = new Date(c.updatedAt).getTime();
    if (t >= startOfToday) {
      today.push(c);
    } else if (t >= startOfToday - 7 * DAY) {
      week.push(c);
    } else {
      older.push(c);
    }
  }
  return [
    { label: 'Heute', items: today },
    { label: 'Letzte 7 Tage', items: week },
    { label: 'Älter', items: older },
  ].filter((g) => g.items.length > 0);
}

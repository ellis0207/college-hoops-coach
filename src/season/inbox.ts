import type { GameDate, InboxItem, SeasonState } from '../core/types';
import { dayKey } from './calendar';

export function notify(state: SeasonState, date: GameDate, m: Omit<InboxItem, 'id' | 'day' | 'hour' | 'read'>): void {
  state.inbox.push({ ...m, id: state.nextInboxId++, day: dayKey(date), hour: date.hour, read: false });
  if (state.inbox.length > 400) state.inbox.splice(0, state.inbox.length - 400);
}

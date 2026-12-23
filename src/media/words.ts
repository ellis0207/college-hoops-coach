import type { Reputations, World } from '../core/types';
import { ensureMedia, reporterRel } from './state';

/** How you come across, in words only (13.13). */

const band = (v: number, xs: [string, string, string, string, string]) => xs[v < 22 ? 0 : v < 42 ? 1 : v < 60 ? 2 : v < 80 ? 3 : 4];
const REP: Record<keyof Reputations, { label: string; words: [string, string, string, string, string] }> = {
  recruits: { label: 'Recruits', words: ['Families have heard things. Your calls go to voicemail.', 'They take the call, and then they ask around.', 'They know the school better than they know you.', 'Kids want to hear from you.', 'Players grow up wanting to play for you.'] },
  coaches: { label: 'Other coaches', words: ['You eat alone at the coaching clinic.', 'They are polite, and they keep it short.', 'You are one of the group.', 'They return your calls and laugh at your stories.', 'Other coaches send their own sons to your camp.'] },
  ads: { label: 'Other athletic directors', words: ['Your name gets crossed off early.', 'They have concerns, and they share them with each other.', 'They know the name and not much else.', 'They speak well of you when your name comes up.', 'You are on every list in every desk drawer.'] },
  media: { label: 'The press', words: ['They sharpen their pencils when you walk in.', 'They expect a short answer and usually get one.', 'Professional. Nobody saves you a seat.', 'They like you, and it shows in the second paragraph.', 'You could read the phone book and they would print it.'] },
  fans: { label: 'Your fans', words: ['They boo the introductions.', 'They want to like you. You are making it hard.', 'They will decide by February.', 'They wave you down at the grocery store.', 'Babies are being named after you.'] },
  rivals: { label: 'Rival fans', words: ['There is a song about you. It cannot be played on the radio.', 'They boo you, and they enjoy it.', 'They know who you are. That is enough.', 'They hate losing to you, and they respect it.', 'They wish you worked for them, and they hate that too.'] },
};
export const repWords = (world: World): { label: string; text: string }[] => (Object.keys(REP) as (keyof Reputations)[]).map((k) => ({ label: REP[k].label, text: band(ensureMedia(world).rep[k], REP[k].words) }));
export const reporterWords = (world: World, id: string): string => band(reporterRel(world, id), ['Out to get you', 'Skeptical of you', 'Fair to you', 'Likes covering you', 'In your corner']);
export const STYLE_WORDS: Record<string, string> = { measured: 'Careful and even', 'hot-take': 'Loud, and rarely sorry', analytical: 'Brings a spreadsheet', 'old-school': 'Misses the old days', insider: 'Knows somebody everywhere' };
export const credibilityWords = (v: number) => (v >= 16 ? 'When they report it, it happens.' : v >= 11 ? 'Usually right.' : v >= 6 ? 'Right about half the time.' : 'Has been wrong before, and will be again.');

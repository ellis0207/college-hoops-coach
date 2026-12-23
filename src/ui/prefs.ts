import { create } from 'zustand';
import type { Camera } from './live/cameras';

/** Settings for this browser, not for one world (14.09): speed, stops, sound, picture. */
export interface Prefs {
  view: '3d' | '2d';
  quality: 'low' | 'medium' | 'high';
  camera: Camera;
  replays: boolean;
  /** Cut to the coach when he reacts. */
  coachCuts: boolean;
  /** Index into the live game speeds. */
  speed: number;
  sound: boolean;
  volume: number;
  /** Pause a live game when it gets tight late, and at every timeout. */
  pauseLate: boolean;
  pauseTimeouts: boolean;
  /** What stops the clock when you skip ahead. */
  stopInjuries: boolean;
  stopCalendar: boolean;
  stopCareer: boolean;
  /** Dress the menus in your school's colors. */
  teamColors: boolean;
  textSize: 'normal' | 'large';
  faces: boolean;
  lessons: string[];
}

export const DEFAULT_PREFS: Prefs = {
  view: '3d', quality: 'medium', camera: 'broadcast', replays: true, coachCuts: true, speed: 2, sound: true, volume: 0.6,
  pauseLate: false, pauseTimeouts: false, stopInjuries: true, stopCalendar: true, stopCareer: true, teamColors: true, textSize: 'normal', faces: true, lessons: [],
};
const KEY = 'college-hoops-coach:prefs';

function read(): Prefs {
  try { return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return { ...DEFAULT_PREFS }; }
}

export const usePrefs = create<Prefs & { set: (p: Partial<Prefs>) => void }>((set, get) => ({
  ...read(),
  set: (p) => {
    set(p);
    // Browsers can refuse storage; the setting still holds until the page closes.
    try { const { set: _, ...rest } = get(); void _; localStorage.setItem(KEY, JSON.stringify(rest)); } catch { /* not saved */ }
  },
}));

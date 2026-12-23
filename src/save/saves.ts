import { openDB, type IDBPDatabase } from 'idb';
import type { World } from '../core/types';
import { WORLD_VERSION } from '../gen/world';
import { ensureSeason } from '../season/season';
import { addMissingClasses } from '../season/rollover';
import { ensureRoster } from '../roster/office';
import { ensureLife } from '../league/state';
import { ensureMedia } from '../media/state';
import { ensureCareer } from '../career/people';

/** Save system (mechanics 14.04 and 14.05): browser save slots, autosave, file export and import. */

export const MAX_SLOTS = 8;
export const AUTOSAVE_SLOT = 'autosave';

export interface SaveMeta {
  slot: string; // 'slot1'..'slot8' or 'autosave'
  name: string;
  savedAt: string;
  season: number;
  date: World['date'];
  seed: string;
  version: number;
  teams: number;
  players: number;
}

const DB_NAME = 'college-hoops-coach';
let dbPromise: Promise<IDBPDatabase> | null = null;

function db(): Promise<IDBPDatabase> {
  dbPromise ??= openDB(DB_NAME, 1, {
    upgrade(d) {
      d.createObjectStore('meta', { keyPath: 'slot' });
      d.createObjectStore('worlds');
    },
  });
  return dbPromise;
}

/** For tests: forget the open connection. */
export function resetDbForTests() {
  dbPromise = null;
}

export function metaFor(world: World, slot: string, name: string): SaveMeta {
  return {
    slot,
    name,
    savedAt: new Date().toISOString(),
    season: world.season,
    date: world.date,
    seed: world.seed,
    version: world.version,
    teams: Object.keys(world.teams).length,
    players: Object.keys(world.players).length,
  };
}

export async function saveWorld(world: World, slot: string, name: string): Promise<SaveMeta> {
  const d = await db();
  const meta = metaFor(world, slot, name);
  const tx = d.transaction(['meta', 'worlds'], 'readwrite');
  await Promise.all([tx.objectStore('worlds').put(world, slot), tx.objectStore('meta').put(meta), tx.done]);
  return meta;
}

export async function autosave(world: World, name: string): Promise<SaveMeta> {
  return saveWorld(world, AUTOSAVE_SLOT, name);
}

export async function loadWorld(slot: string): Promise<World | undefined> {
  const w = (await (await db()).get('worlds', slot)) as World | undefined;
  return w ? migrate(w) : undefined;
}

export async function listSaves(): Promise<SaveMeta[]> {
  const all = (await (await db()).getAll('meta')) as SaveMeta[];
  return all.sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1));
}

export async function deleteSave(slot: string): Promise<void> {
  const d = await db();
  const tx = d.transaction(['meta', 'worlds'], 'readwrite');
  await Promise.all([tx.objectStore('worlds').delete(slot), tx.objectStore('meta').delete(slot), tx.done]);
}

/** First empty numbered slot, or null when all are used. */
export async function freeSlot(): Promise<string | null> {
  const used = new Set((await listSaves()).map((s) => s.slot));
  for (let i = 1; i <= MAX_SLOTS; i++) if (!used.has(`slot${i}`)) return `slot${i}`;
  return null;
}

/** Upgrade older saves when the world format changes. */
export function migrate(world: World): World {
  if (world.version > WORLD_VERSION) throw new Error('This save was made by a newer version of the game.');
  // Version 2 added the season: schedules, standings, polls and tournaments.
  if (world.version < 2) {
    ensureSeason(world);
    world.history ??= [];
    world.version = 2;
  }
  // Version 3 added roster building: recruiting files, contracts, the portal and the draft.
  if (world.version < 3) {
    addMissingClasses(world);
    ensureRoster(world);
    world.version = 3;
  }
  // Version 4 added the coaching career: the carousel, staff, budgets and your own coach.
  if (world.version < 4) {
    ensureCareer(world);
    world.version = 4;
  }
  // Version 5 added the media, and a sport that changes: realignment, rules and NCAA cases.
  if (world.version < 5) {
    ensureLife(world);
    ensureMedia(world);
    world.version = 5;
  }
  return world;
}

// ---- File export and import ----

interface SaveFile {
  format: 'college-hoops-coach-save';
  meta: SaveMeta;
  world: World;
}

/** Gzipped JSON. Returns a Blob the UI can download as a .hoops file. */
export async function exportWorld(world: World, name: string): Promise<Blob> {
  const file: SaveFile = { format: 'college-hoops-coach-save', meta: metaFor(world, 'export', name), world };
  const json = new Blob([JSON.stringify(file)], { type: 'application/json' });
  const gz = json.stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(gz).blob();
}

export async function importWorld(blob: Blob): Promise<{ world: World; name: string }> {
  const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  const gzipped = head[0] === 0x1f && head[1] === 0x8b;
  const text = gzipped
    ? await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text()
    : await blob.text();
  const file = JSON.parse(text) as SaveFile;
  if (file.format !== 'college-hoops-coach-save' || !file.world) throw new Error('That file is not a College Hoops Coach save.');
  return { world: migrate(file.world), name: file.meta?.name ?? 'Imported save' };
}

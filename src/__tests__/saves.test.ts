import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { generateWorld } from '../gen/world';
import { deleteSave, exportWorld, freeSlot, importWorld, listSaves, loadWorld, saveWorld, autosave } from '../save/saves';

describe('save system', () => {
  const world = generateWorld({ seed: 'save-test', recruitClasses: 0 });

  it('saves, lists, loads and deletes slots', async () => {
    expect(await freeSlot()).toBe('slot1');
    await saveWorld(world, 'slot1', 'My career');
    await autosave(world, 'My career');
    const saves = await listSaves();
    expect(saves.map((s) => s.slot).sort()).toEqual(['autosave', 'slot1']);
    const loaded = await loadWorld('slot1');
    expect(Object.keys(loaded!.players).length).toBe(Object.keys(world.players).length);
    expect(await freeSlot()).toBe('slot2');
    await deleteSave('slot1');
    expect((await listSaves()).length).toBe(1);
  });

  it('round-trips through an export file', async () => {
    const blob = await exportWorld(world, 'Export test');
    const { world: back, name } = await importWorld(blob);
    expect(name).toBe('Export test');
    expect(back.seed).toBe('save-test');
    expect(Object.keys(back.teams).length).toBe(1530);
    console.log(`export size: ${(blob.size / 1024 / 1024).toFixed(2)} MB`);
  });

  it('brings a save from before the media phase up to date', async () => {
    const old = structuredClone(world);
    old.version = 4; delete old.press; delete old.life;
    const { world: back } = await importWorld(await exportWorld(old, 'Old'));
    expect(back.version).toBe(5);
    expect(back.press!.news).toEqual([]);
    expect(back.life!.rules.shotClock).toBe(30);
  }, 30_000);
});

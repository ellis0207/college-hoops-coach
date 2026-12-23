import { useEffect, useState } from 'react';
import { MAX_SLOTS, autosave, exportWorld, listSaves, saveWorld, type SaveMeta } from '../../save/saves';
import { EXPORTS, exportName } from '../../save/csv';
import { hosted, saveFile } from '../download';
import { useGame } from '../store';

export function SavesPage() {
  const { world, saveName, slot, setSlot, setWorld } = useGame();
  const [saves, setSaves] = useState<SaveMeta[]>([]);
  const [name, setName] = useState(saveName);
  const [msg, setMsg] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const refresh = () => listSaves().then(setSaves);
  useEffect(() => { refresh(); }, []);

  async function saveTo(target: string) {
    await saveWorld(world!, target, name || saveName);
    setSlot(target, name || saveName);
    setBad(false);
    setMsg(`Saved to slot ${target.replace('slot', '')}.`);
    refresh();
  }

  const tell = (r: { ok: boolean; text: string }) => { setBad(!r.ok); setMsg(r.text); };

  async function download() {
    const packed = await exportWorld(world!, name || saveName);
    const file = (name || saveName).replace(/[^\w-]+/g, '-');
    // The claude.ai page only allows common file types, so the save goes out as plain JSON there. Import reads both.
    tell(hosted() ? await saveFile(`${file}.json`, await new Response(packed.stream().pipeThrough(new DecompressionStream('gzip'))).blob()) : await saveFile(`${file}.hoops`, packed));
  }

  async function sheet(id: string) {
    // The mark at the front tells Excel the file is UTF-8.
    tell(await saveFile(exportName(world!, id), new Blob(['\uFEFF', EXPORTS.find((e) => e.id === id)!.build(world!)], { type: 'text/csv;charset=utf-8' })));
  }

  const bySlot = Object.fromEntries(saves.map((s) => [s.slot, s]));
  return (
    <div className="page narrow">
      <h1 className="page-title">Save and load</h1>
      <label className="field">
        <span>Save name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="row">
        {slot && <button className="primary" onClick={() => saveTo(slot)}>Save to slot {slot.replace('slot', '')}</button>}
        <button className="ghost" onClick={download}>Download save file</button>
        <button className="ghost" onClick={async () => { await autosave(world!, saveName); tell({ ok: true, text: 'Autosaved.' }); refresh(); }}>Autosave now</button>
      </div>
      {msg && <p className={bad ? 'error' : 'ok'} role="status">{msg}</p>}
      <h2>Slots</h2>
      <ul className="save-list">
        {Array.from({ length: MAX_SLOTS }, (_, i) => `slot${i + 1}`).map((s) => (
          <li key={s}>
            <span className="save-open static">
              <strong>Slot {s.replace('slot', '')}{s === slot ? ' (current)' : ''}</strong>
              <span>{bySlot[s] ? `${bySlot[s].name}, saved ${new Date(bySlot[s].savedAt).toLocaleString()}` : 'Empty'}</span>
            </span>
            <button className="ghost" onClick={() => saveTo(s)}>{bySlot[s] ? 'Overwrite' : 'Save here'}</button>
          </li>
        ))}
      </ul>
      <h2>Spreadsheets</h2>
      <p className="muted">CSV files that open in Excel, Google Sheets or anything else.</p>
      <ul className="save-list">{EXPORTS.filter((x) => x.id !== 'career' || world!.career?.user).map((x) => <li key={x.id}><span className="save-open static"><strong>{x.label}</strong><span>{x.text}</span></span><button className="ghost" onClick={() => sheet(x.id)}>Download</button></li>)}</ul>
      <button className="ghost" onClick={() => setWorld(null)}>Quit to main menu</button>
    </div>
  );
}

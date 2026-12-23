import { useEffect, useState } from 'react';
import { MAX_SLOTS, autosave, exportWorld, listSaves, saveWorld, type SaveMeta } from '../../save/saves';
import { EXPORTS, exportName } from '../../save/csv';
import { useGame } from '../store';

export function SavesPage() {
  const { world, saveName, slot, setSlot, setWorld } = useGame();
  const [saves, setSaves] = useState<SaveMeta[]>([]);
  const [name, setName] = useState(saveName);
  const [msg, setMsg] = useState<string | null>(null);
  const refresh = () => listSaves().then(setSaves);
  useEffect(() => { refresh(); }, []);

  async function saveTo(target: string) {
    await saveWorld(world!, target, name || saveName);
    setSlot(target, name || saveName);
    setMsg(`Saved to slot ${target.replace('slot', '')}.`);
    refresh();
  }

  async function download() {
    const blob = await exportWorld(world!, name || saveName);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(name || saveName).replace(/[^\w-]+/g, '-')}.hoops`;
    a.click();
    URL.revokeObjectURL(a.href);
    setMsg('Save file downloaded.');
  }

  function sheet(id: string) {
    const x = EXPORTS.find((e) => e.id === id)!;
    // The mark at the front tells Excel the file is UTF-8.
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\uFEFF', x.build(world!)], { type: 'text/csv;charset=utf-8' }));
    a.download = exportName(world!, id);
    a.click();
    URL.revokeObjectURL(a.href);
    setMsg(`${x.label} downloaded.`);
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
        <button className="ghost" onClick={async () => { await autosave(world!, saveName); setMsg('Autosaved.'); refresh(); }}>Autosave now</button>
      </div>
      {msg && <p className="ok" role="status">{msg}</p>}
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

import { useMemo, useState, type RefObject } from 'react';
import { TeamBadge } from './bits';
import { useGame } from './store';

/** Type-ahead picker over every school in the world. */
export function SchoolPicker({ onPick, placeholder, label, inputRef, initial = '' }: {
  onPick: (id: string) => void;
  placeholder: string;
  label: string;
  inputRef?: RefObject<HTMLInputElement | null>;
  initial?: string;
}) {
  const { world } = useGame();
  const [q, setQ] = useState(initial);
  const [sel, setSel] = useState(0);
  const [open, setOpen] = useState(false);
  const index = useMemo(
    () => Object.values(world!.schools).filter((s) => world!.teams[s.id]).map((s) => ({ s, key: `${s.short} ${s.name} ${s.nickname} ${s.city} ${s.state}`.toLowerCase() })),
    [world],
  );
  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    // Exact names first, then names that start with the text (shortest first), then anything containing it.
    const starts = index.filter((x) => x.s.short.toLowerCase().startsWith(t)).sort((x, y) => x.s.short.length - y.s.short.length);
    const rest = index.filter((x) => !x.s.short.toLowerCase().startsWith(t) && x.key.includes(t));
    return [...starts, ...rest].slice(0, 8).map((x) => x.s);
  }, [q, index]);
  const pick = (id: string) => { onPick(id); setQ(initial ? world!.schools[id].short : ''); setOpen(false); };
  return (
    <div className="picker">
      <input
        ref={inputRef}
        type="search"
        placeholder={placeholder}
        aria-label={label}
        value={q}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { setQ(e.target.value); setSel(0); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setSel((i) => Math.min(i + 1, results.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setSel((i) => Math.max(i - 1, 0)); }
          if (e.key === 'Enter' && results[sel]) pick(results[sel].id);
          if (e.key === 'Escape') { setOpen(false); (e.target as HTMLInputElement).blur(); }
        }}
      />
      {open && results.length > 0 && (
        <ul className="search-results" role="listbox">
          {results.map((s, i) => (
            <li key={s.id} role="option" aria-selected={i === sel}>
              <button className={i === sel ? 'on' : ''} onMouseEnter={() => setSel(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(s.id)}>
                <TeamBadge school={s} size={20} />
                <span>{s.short}<small>{world!.conferences[world!.teams[s.id].conferenceId]?.short}</small></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

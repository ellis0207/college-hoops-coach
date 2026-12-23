import { useState } from 'react';
import type { Player, Team, World } from '../../core/types';
import { ruleSetFor } from '../../roster/rules';
import type { ContractTerms } from '../../roster/market';
import { SchoolPicker } from '../SchoolPicker';
import { RowFace } from '../bits';
import { useGame } from '../store';

/** The world, the team you run and its program file. Redraws on every change. */
export function useProgram(): { w: World; t: Team | null } {
  const { world } = useGame();
  useGame((s) => s.tick);
  const id = world!.seasonState?.followTeamId;
  return { w: world!, t: id ? world!.teams[id] : null };
}

export function NeedTeam({ title }: { title: string }) {
  const { mutate, world, go } = useGame();
  if (world!.career?.user) {
    return (
      <div className="page">
        <h1 className="page-title">{title}</h1>
        <p className="lede">You are between jobs, so there is no team to run.</p>
        <button className="primary" onClick={() => go({ page: 'jobs' })}>Look for a job</button>
      </div>
    );
  }
  return (
    <div className="page">
      <h1 className="page-title">{title}</h1>
      <p className="lede">Pick the program you want to run first.</p>
      <div className="picker-narrow"><SchoolPicker placeholder="Find a school" label="Your team" onPick={(id) => mutate((x) => { x.seasonState!.followTeamId = id; })} /></div>
    </div>
  );
}

/** The result of the last thing you clicked, shown beside it. */
export function Note({ k }: { k: string }) {
  const note = useGame((s) => s.note);
  if (note?.key !== k) return null;
  return <p className={note.ok ? 'ctl-msg' : 'ctl-msg bad'} role="status">{note.text}</p>;
}

export function PlayerLink({ p, children, face = false }: { p: Player; children?: React.ReactNode; face?: boolean }) {
  const go = useGame((s) => s.go);
  return <button className={face ? 'link-plain with-face' : 'link-plain'} onClick={() => go({ page: 'player', id: p.id })}>{face && <RowFace p={p} />}<strong>{p.firstName} {p.lastName}</strong>{children}</button>;
}

export const dollars = (n: number) => `$${n.toLocaleString()}`;

/** Write a deal: money, length, buyout, claw-back and who pays (8.04). */
export function DealForm({ team, start, button, onSubmit, disabled, moneyless }: {
  team: Team; start: number; button: string; onSubmit: (t: ContractTerms) => void; disabled?: string | null; moneyless?: boolean;
}) {
  const { world } = useGame();
  const rules = ruleSetFor(world!, team);
  const [amount, setAmount] = useState(String(start || ''));
  const [years, setYears] = useState(1);
  const [buyout, setBuyout] = useState(0);
  const [clawback, setClawback] = useState(false);
  const [source, setSource] = useState<ContractTerms['source']>(rules.schoolPay ? 'share' : 'collective');
  const n = Math.max(0, Math.min(20_000_000, Math.round(Number(amount.replace(/[^0-9.]/g, '')) || 0)));
  return (
    <div className="deal">
      {!moneyless && (
        <div className="row">
          <label className="ctl-field">Dollars a year
            <input inputMode="numeric" value={amount} placeholder="0" onChange={(e) => setAmount(e.target.value)} />
          </label>
          <label className="ctl-field">Length
            <select value={years} onChange={(e) => setYears(Number(e.target.value))}><option value={1}>One season</option><option value={2}>Two seasons</option><option value={3}>Three seasons</option></select>
          </label>
          <label className="ctl-field">Buyout if he leaves early
            <select value={buyout} onChange={(e) => setBuyout(Number(e.target.value))}><option value={0}>None</option><option value={0.25}>A quarter of a year&apos;s pay</option><option value={0.5}>Half a year&apos;s pay</option><option value={1}>A full year&apos;s pay</option></select>
          </label>
          <label className="ctl-field">Paid by
            <select value={source} onChange={(e) => setSource(e.target.value as ContractTerms['source'])}>
              {rules.schoolPay && <option value="share">The school (revenue share)</option>}
              <option value="collective">The collective{rules.clearinghouse ? ' (needs clearinghouse approval)' : ''}</option>
            </select>
          </label>
        </div>
      )}
      {!moneyless && <label className="ctl-check small"><input type="checkbox" checked={clawback} onChange={(e) => setClawback(e.target.checked)} /> Claw back money if he leaves midseason</label>}
      <p><button className="primary small-btn" disabled={!!disabled} title={disabled ?? undefined} onClick={() => onSubmit({ amount: n, years, buyout: Math.round(n * buyout), clawback, source })}>{button}</button></p>
    </div>
  );
}

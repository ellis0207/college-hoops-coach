import { useState } from 'react';
import type { BonusKind, Player, Team, World } from '../../core/types';
import { ruleSetFor } from '../../roster/rules';
import { BONUSES, canHaveBonuses, type ContractTerms } from '../../roster/market';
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
const BONUS_KINDS = Object.keys(BONUSES) as BonusKind[];
/** Bonuses and the portal penalty in words, for contract lines. */
export function dealExtras(c: { exit?: number; bonuses?: { kind: BonusKind; amount: number }[] } | undefined): string {
  if (!c) return '';
  const b = (c.bonuses ?? []).map((x) => `${dollars(x.amount)} for ${BONUSES[x.kind].text}`);
  return [b.length ? `Bonuses: ${b.join(', ')}.` : '', c.exit ? `Entering the portal costs him ${dollars(c.exit)}.` : ''].filter(Boolean).join(' ');
}

export function DealForm({ team, player, start, button, onSubmit, disabled, moneyless }: {
  team: Team; player: Player; start: number; button: string; onSubmit: (t: ContractTerms) => void; disabled?: string | null; moneyless?: boolean;
}) {
  const { world } = useGame();
  const rules = ruleSetFor(world!, team);
  const [amount, setAmount] = useState(String(start || ''));
  const [years, setYears] = useState(1);
  const [buyout, setBuyout] = useState(0);
  const [clawback, setClawback] = useState(false);
  const [exit, setExit] = useState(0);
  const [bonus, setBonus] = useState<Partial<Record<BonusKind, number>>>({});
  const [source, setSource] = useState<ContractTerms['source']>(rules.schoolPay ? 'share' : 'collective');
  const n = Math.max(0, Math.min(20_000_000, Math.round(Number(amount.replace(/[^0-9.]/g, '')) || 0)));
  const bonuses = BONUS_KINDS.filter((k) => bonus[k]).map((k) => ({ kind: k, amount: Math.round(n * bonus[k]!) })).filter((b) => b.amount > 0);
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
          <label className="ctl-field">Penalty for entering the portal
            <select value={exit} onChange={(e) => setExit(Number(e.target.value))}><option value={0}>None</option><option value={0.1}>A tenth of a year&apos;s pay</option><option value={0.25}>A quarter of a year&apos;s pay</option><option value={0.5}>Half a year&apos;s pay</option></select>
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
      {!moneyless && (canHaveBonuses(player) ? (
        <details className="bonuses">
          <summary>Incentives{bonuses.length ? ` (${bonuses.length})` : ''}</summary>
          <p className="muted small">Paid after the season, on top of his salary, if it happens. They count against this year&apos;s money.</p>
          {BONUS_KINDS.map((k) => (
            <label key={k} className="ctl-field">{BONUSES[k].label}
              <select value={bonus[k] ?? 0} onChange={(e) => setBonus({ ...bonus, [k]: Number(e.target.value) })}><option value={0}>No bonus</option>{([[0.05, 'A twentieth'], [0.1, 'A tenth'], [0.25, 'A quarter'], [0.5, 'Half']] as const).map(([v, l]) => <option key={v} value={v}>{l} of a year&apos;s pay{n ? `, ${dollars(Math.round(n * v))}` : ''}</option>)}</select>
            </label>
          ))}
        </details>
      ) : <p className="muted small">He is here on a student visa, so the school&apos;s lawyers won&apos;t let you tie pay to performance.</p>)}
      <p><button className="primary small-btn" disabled={!!disabled} title={disabled ?? undefined} onClick={() => onSubmit({ amount: n, years, buyout: Math.round(n * buyout), clawback, ...(exit && n ? { exit: Math.round(n * exit) } : {}), ...(bonuses.length ? { bonuses } : {}), source })}>{button}</button></p>
    </div>
  );
}

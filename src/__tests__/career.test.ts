import { beforeAll, describe, expect, it } from 'vitest';
import type { PendingScene, World } from '../core/types';
import { Rng } from '../core/rng';
import { randomFace } from '../gen/face';
import { generateWorld } from '../gen/world';
import { addDays, dayKey, seasonCalendar } from '../season/calendar';
import { ensureSeason } from '../season/season';
import { runPoll } from '../season/ratings';
import { judgeCoach, vacate } from '../career/carousel';
import { BACKGROUNDS, COACH_TRAITS, difficultyWords, startCareer, suggestedJobs, type CoachProfile } from '../career/create';
import { FACILITIES, attendance, defaultTicket, ensureDept, facilityWords, fillRate, gateWords, opsSpent, priorityWords, proposeProject, setSpend, ticketWords } from '../career/dept';
import { coachPull, homeTies, withStaff } from '../career/effects';
import { QUESTIONS, acceptOffer, answerInterview, chancesWords, counterOffer, fireUser, hireAgent, interviewQuestion, outMonth, reachOut, resign, retire, setOutWork } from '../career/jobs';
import { hallVote, legacyParts, legacyScore, scoreWords, winsList } from '../career/legacy';
import { ensureCareer, jobValue, userCoach, userOf, userTeam } from '../career/people';
import type { TeamResult } from '../career/results';
import { answerScene, buildScene, pushScene } from '../career/scenes';
import { adWords, adminWords, securityWords } from '../career/security';
import { ageWords, archetype, growUser, loyaltyWords, reputationWords } from '../career/skills';
import { ROLE_ORDER, candidates, fireStaff, hireStaff, openSlots, personalityNotes, poolLeft, relWords, staffAsk, staffRead, staffRoomWords } from '../career/staff';
import { careerDay } from '../career/tick';

let base: World;
const ME = 'dayton';
const NO_DIGITS = /^[^0-9]+$/;
const profile = (over: Partial<CoachProfile> = {}): CoachProfile => ({
  first: 'Pat', last: 'Tester', age: 41, face: randomFace(new Rng('f'), { age: 41 }), hometown: { city: 'Lima', state: 'OH' }, almaMaterId: 'ohio-state', background: 'career-assistant',
  traits: ['calm', 'teacher'], philosophy: { recruiting: 'balanced', culture: 'balanced', emphasis: 'balanced' }, style: { tempo: 10, offense: 'motion', defense: 'pack-line' }, ...over,
});
const fresh = (over: Partial<CoachProfile> = {}, team = ME): World => { const w = structuredClone(base); startCareer(w, profile(over), team); return w; };
const setDay = (w: World, d: string) => { const [year, month, day] = d.split('-').map(Number); w.date = { year, month, day, hour: 9 }; };

beforeAll(() => { base = generateWorld({ seed: 'career-test' }); ensureSeason(base); }, 60_000);

describe('creating a coach', () => {
  it('puts you in charge and moves the old coach out with his record', () => {
    const old = base.teams[ME].headCoachId;
    const w = fresh();
    expect(userTeam(w)?.id).toBe(ME);
    expect(w.teams[ME].headCoachId).toBe(w.userCoachId);
    expect(w.seasonState!.followTeamId).toBe(ME);
    expect(w.coaches[old].teamId).toBeNull();
    expect(userOf(w)!.contract!.salary).toBeGreaterThan(50_000);
    expect(new Set(Object.keys(w.coaches)).size).toBe(Object.values(w.coaches).length);
  });
  it('makes backgrounds feel different', () => {
    const star = userCoach(fresh({ background: 'star-player', traits: [] }))!;
    const nerd = userCoach(fresh({ background: 'analytics', traits: [] }))!;
    expect(star.skills.recruiting).toBeGreaterThan(nerd.skills.recruiting);
    expect(nerd.skills.scouting).toBeGreaterThan(star.skills.scouting);
    expect(BACKGROUNDS).toHaveLength(5);
    expect(COACH_TRAITS.length).toBeGreaterThan(5);
  });
  it('suggests jobs at different levels of difficulty', () => {
    const jobs = suggestedJobs(base, 'ohio-state', 'OH', 'x');
    expect(jobs.length).toBeGreaterThan(5);
    expect(new Set(jobs.map((j) => difficultyWords(base, j.teamId).label)).size).toBeGreaterThan(2);
  });
  it('opens doors at home', () => {
    const ties = homeTies(fresh(), base.teams[ME]);
    expect(ties.OH).toBeGreaterThan(20);
    expect(ties.CA).toBeUndefined();
  });
});

describe('hidden values stay hidden', () => {
  it('never puts a number in the words', () => {
    const w = fresh();
    const u = userOf(w)!;
    const c = userCoach(w)!;
    const t = userTeam(w)!;
    const all: string[] = [];
    for (let v = 0; v <= 100; v += 4) {
      u.security = v; u.ad = v; t.fanMood = v; c.reputation = v;
      ensureDept(w, t).ticket = 2 + v;
      all.push(securityWords(w), adWords(w), loyaltyWords(v), relWords(v), staffRoomWords(v), facilityWords(v / 10), reputationWords(c), ageWords(25 + v * 0.6), scoreWords(v * 16), ticketWords(t), chancesWords(w, w.teams.duke));
    }
    all.push(gateWords(t), priorityWords(w, t), archetype(u, c).text, difficultyWords(w, ME).text, ...Object.values(w.admins).slice(0, 80).map(adminWords));
    for (const id of t.staffIds) { const r = staffRead(w, w.coaches[id]); all.push(r.grade, ...r.notes, ...personalityNotes(w.coaches[id])); }
    for (const s of all) expect(s).toMatch(NO_DIGITS);
  });
});

describe('the athletic department', () => {
  it('starts inside its budget and refuses to overspend', () => {
    const w = fresh();
    const t = userTeam(w)!;
    const d = ensureDept(w, t);
    expect(opsSpent(w, t)).toBeLessThanOrEqual(d.ops);
    for (const k of ['travel', 'recruiting', 'nutrition', 'analytics', 'equipment'] as const) setSpend(w, k, 2);
    expect(opsSpent(w, t)).toBeLessThanOrEqual(d.ops);
  });
  it('fills fewer seats at higher prices', () => {
    const w = fresh();
    const t = userTeam(w)!;
    const d = ensureDept(w, t);
    d.ticket = defaultTicket(t);
    const normal = fillRate(w, t);
    d.ticket *= 3;
    expect(fillRate(w, t)).toBeLessThan(normal);
    const g = w.seasonState!.games.find((x) => x.homeId === ME && !x.neutral)!;
    expect(attendance(w, g)).toBeLessThanOrEqual(w.schools[ME].arena.capacity);
    expect(attendance(w, g)).toBeGreaterThan(0);
  });
  it('builds what was promised in the contract', () => {
    const w = fresh();
    const t = userTeam(w)!;
    userOf(w)!.promises.push({ by: 'school', kind: 'facility', text: 'x', made: dayKey(w.date), season: 2029, teamId: t.id, status: 'open' });
    expect(proposeProject(w, FACILITIES[2].key).ok).toBe(true);
    expect(ensureDept(w, t).project?.key).toBe('locker');
  });
});

describe('staff', () => {
  it('offers candidates for every role, and hires within the pool', () => {
    const w = fresh();
    const t = userTeam(w)!;
    ensureDept(w, t).staffPool = 5_000_000;
    for (const role of ROLE_ORDER) {
      if (openSlots(w, t, role) <= 0) continue;
      const list = candidates(w, role);
      expect(list.length, role).toBeGreaterThan(1);
      const c = list[0];
      const before = t.staffIds.length;
      const r = hireStaff(w, c.id, role, staffAsk(w, c, role, t) * 2, 3);
      expect(r.ok, r.text).toBe(true);
      expect(t.staffIds).toHaveLength(before + 1);
      expect(c.teamId).toBe(t.id);
    }
    ensureDept(w, t).staffPool = 0;
    fireStaff(w, t.staffIds[0]);
    expect(poolLeft(w, t)).toBeLessThan(0);
    const role = ROLE_ORDER.find((r) => openSlots(w, t, r) > 0)!;
    expect(hireStaff(w, candidates(w, role)[0].id, role, 50_000, 2).ok).toBe(false);
  });
  it('lets a strong bench lift a head coach a little', () => {
    const w = fresh();
    const t = userTeam(w)!;
    const hc = { name: 'x', offense: 8, defense: 8, inGame: 8, motivation: 8, adaptability: 8 };
    for (const id of t.staffIds) { w.coaches[id].skills.offense = 18; }
    const out = withStaff(hc, w, t);
    expect(out.offense).toBeGreaterThan(9);
    expect(out.offense).toBeLessThan(13);
  });
});

describe('meetings', () => {
  it('has a reply for every choice in every kind of meeting', () => {
    let x = fresh();
    const t = userTeam(x)!;
    const staff = t.staffIds[0];
    const kinds: Omit<PendingScene, 'id' | 'day'>[] = [
      { kind: 'goals', personId: t.adId, title: 'a' }, { kind: 'pressure', personId: t.adId, title: 'a' }, { kind: 'president', personId: t.presidentId, title: 'a' }, { kind: 'reporter', title: 'a' },
      ...['beat', 'met', 'missed'].map((verdict) => ({ kind: 'review', personId: t.adId, title: 'a', data: { verdict, mood: 'cold' } })),
      ...['nephew', 'rotation', 'seat', 'coach', 'schedule'].map((demand) => ({ kind: 'booster', personId: t.boosterIds[0], title: 'a', data: { demand } })),
      { kind: 'staff-clash', personId: staff, title: 'a', data: { other: t.staffIds[1] } }, { kind: 'staff-raise', personId: staff, title: 'a' }, { kind: 'poach', personId: staff, title: 'a', data: { to: 'duke', pay: 300_000 } },
      { kind: 'story', title: 'a', data: { n: 0 } }, { kind: 'story', title: 'a', data: { n: 1 } }, { kind: 'age', personId: t.adId, title: 'a' },
    ];
    for (const k of kinds) {
      const probe = buildScene(x, { ...k, id: 1, day: dayKey(x.date) });
      expect(probe.options.length).toBeGreaterThan(1);
      for (const o of probe.options) {
        const u = userOf(x)!;
        u.scenes = [];
        pushScene(x, k);
        const mine = u.scenes[0];
        const reply = answerScene(x, mine, o.id);
        expect(reply.length, `${k.kind}/${o.id}`).toBeGreaterThan(8);
        expect(reply).not.toMatch(/undefined|NaN/);
        expect(u.scenes).not.toContain(mine);
        // Some answers end things: a coach leaves, or you do. Start over with a new world after those.
        if (userTeam(x)?.staffIds.includes(staff) !== true) x = fresh();
      }
    }
  }, 120_000);
  it('works for all five backgrounds', () => {
    for (const b of BACKGROUNDS) {
      const w = fresh({ background: b.id, age: b.age[0] });
      for (const n of [0, 1]) for (const o of buildScene(w, { id: 90 + n, day: '', kind: 'story', title: '', data: { n } }).options) expect(answerScene(w, { id: 90 + n, day: '', kind: 'story', title: '', data: { n } }, o.id).length).toBeGreaterThan(8);
    }
  }, 60_000);
});

describe('the carousel', () => {
  const result = (over: Partial<TeamResult>): TeamResult => ({ pct: 0.5, exp: 0.5, run: 0, rung: 1, champion: false, finalFour: false, confTitle: false, confTourney: false, ...over });
  it('fires coaches who fall far short and keeps ones who win', () => {
    const w = structuredClone(base);
    let bad = 0; let good = 0;
    const teams = Object.values(w.teams).filter((t) => t.level === 'D1').slice(0, 150);
    for (const t of teams) {
      const c = w.coaches[t.headCoachId];
      c.birthYear = 1980; c.yearsAtSchool = 5; c.contractYears = 2;
      c.seat = 20;
      if (judgeCoach(w, t, result({ pct: 0.2, exp: 0.75 }), new Rng(`a${t.id}`)) === 'fired') bad++;
      c.seat = 0;
      if (judgeCoach(w, t, result({ pct: 0.9, exp: 0.6, run: 2 }), new Rng(`b${t.id}`)) === 'fired') good++;
    }
    expect(bad).toBeGreaterThan(90);
    expect(good).toBeLessThan(4);
  });
  it('opens a job, fills it, and never touches yours', () => {
    const w = fresh();
    const old = w.teams.duke.headCoachId;
    vacate(w, w.teams.duke, 'left', new Rng('v'));
    expect(ensureCareer(w).openings.some((o) => o.teamId === 'duke')).toBe(true);
    let day = dayKey(w.date);
    for (let i = 0; i < 60 && ensureCareer(w).openings.some((o) => o.teamId === 'duke'); i++) { day = addDays(day, 1); setDay(w, day); careerDay(w, day); }
    expect(ensureCareer(w).openings.some((o) => o.teamId === 'duke')).toBe(false);
    expect(w.teams.duke.headCoachId).not.toBe(old);
    expect(w.coaches[w.teams.duke.headCoachId].teamId).toBe('duke');
    expect(userTeam(w)?.id).toBe(ME);
  }, 60_000);
});

describe('changing jobs', () => {
  /** Interview, wait and get to an offer from a school that is easy to impress. */
  function toOffer(w: World): { jobId: number; teamId: string } {
    const u = userOf(w)!;
    userCoach(w)!.reputation = 95;
    const t = Object.values(w.teams).filter((x) => x.level === 'D1' && x.id !== ME && jobValue(x) < 35)[0];
    vacate(w, t, 'left', new Rng('v'));
    ensureCareer(w).openings[0].fill = '2030-01-01';
    expect(reachOut(w, t.id).ok).toBe(true);
    const j = u.jobs[0];
    while (j.stage === 'interview' && interviewQuestion(j)) answerInterview(w, j.id, 0);
    j.score = 50;
    let day = dayKey(w.date);
    for (let i = 0; i < 6 && j.stage !== 'offer'; i++) { day = addDays(day, 1); setDay(w, day); careerDay(w, day); }
    expect(j.stage).toBe('offer');
    return { jobId: j.id, teamId: t.id };
  }
  it('goes from a phone call to a signed contract somewhere new', () => {
    const w = fresh();
    const u = userOf(w)!;
    const { jobId, teamId } = toOffer(w);
    const offer = u.jobs.find((j) => j.id === jobId)!.offer!;
    const small = counterOffer(w, jobId, { ...offer, salary: Math.round(offer.salary * 1.03) });
    expect(small.ok).toBe(true);
    const silly = counterOffer(w, jobId, { ...offer, salary: offer.salary * 6 });
    expect(silly.ok).toBe(false);
    const earned = u.earnings;
    expect(acceptOffer(w, jobId).ok).toBe(true);
    expect(userTeam(w)?.id).toBe(teamId);
    expect(w.seasonState!.followTeamId).toBe(teamId);
    expect(w.coaches[w.teams[ME].headCoachId]?.id).not.toBe(w.userCoachId);
    expect(u.earnings).toBeLessThanOrEqual(earned);
  }, 60_000);
  it('survives being fired, sitting out and running out of calls', () => {
    const w = fresh();
    const u = userOf(w)!;
    const before = u.earnings;
    fireUser(w, 'season');
    expect(u.status).toBe('unemployed');
    expect(u.earnings).toBeGreaterThan(before);
    expect(w.seasonState!.followTeamId).toBeNull();
    expect(setOutWork(w, 'clinics').ok).toBe(true);
    outMonth(w, new Rng('o'));
    retire(w, 'unemployed');
    expect(u.status).toBe('retired');
    expect(u.verdict!.hallOfFame).toBe(false);
    const day = addDays(dayKey(w.date), 1);
    setDay(w, day);
    expect(() => careerDay(w, day)).not.toThrow();
  });
  it('lets you resign and hire an agent', () => {
    const w = fresh();
    expect(hireAgent(w, 4).ok).toBe(false);
    expect(hireAgent(w, 0).ok).toBe(true);
    expect(resign(w).ok).toBe(true);
    expect(userTeam(w)).toBeNull();
  });
  it('has an answer worth giving to every question', () => {
    for (const q of QUESTIONS) { expect(q.options.length).toBeGreaterThan(1); for (const o of q.options) expect(o.reply.length).toBeGreaterThan(5); }
  });
});

describe('growing and being remembered', () => {
  it('gets better young and slips late', () => {
    const young = fresh({ background: 'analytics', age: 30 });
    const a = userCoach(young)!;
    const start = a.skills.inGame + a.skills.recruiting;
    for (let i = 0; i < 8; i++) { young.season++; userOf(young)!.worked = { recruiting: 260 }; growUser(young, userOf(young)!, { pct: 0.8, exp: 0.5, run: 2, rung: 5, champion: false, finalFour: false, confTitle: false, confTourney: false }, 2, new Rng(`g${i}`)); }
    expect(a.skills.inGame + a.skills.recruiting).toBeGreaterThan(start + 1.5);
    const top = a.skills.recruiting;
    young.season = a.birthYear + 70;
    for (let i = 0; i < 8; i++) { young.season++; growUser(young, userOf(young)!, undefined, 0, new Rng(`h${i}`)); }
    expect(a.skills.recruiting).toBeLessThan(top);
  });
  it('votes in a legend and passes on a short career', () => {
    const w = fresh();
    const u = userOf(w)!;
    expect(hallVote(w, u, 'retired').hallOfFame).toBe(false);
    for (let i = 0; i < 28; i++) u.seasons.push({ season: 2026 + i, teamId: 'duke', w: 28, l: 7, cw: 15, cl: 4, place: 1, post: '', run: i % 7 === 0 ? 7 : 4, ncaa: true, title: i % 7 === 0, confTitle: i % 2 === 0, confTourney: i % 3 === 0, goal: '', met: 'met', salary: 5e6, topRecruits: 2, drafted: 1 });
    u.earnings = 1e8;
    expect(legacyScore(legacyParts(w, u))).toBeGreaterThan(900);
    const v = hallVote(w, u, 'retired');
    expect(v.hallOfFame).toBe(true);
    expect(v.quotes.length).toBeGreaterThan(0);
    expect(winsList(w)[0].careerWins).toBeGreaterThan(100);
  });
  it('counts your ballot in the coaches poll', () => {
    const w = fresh();
    const st = w.seasonState!;
    const d1 = Object.values(w.teams).filter((t) => t.level === 'D1');
    d1.forEach((t, i) => { st.netRank[t.id] = i + 1; });
    const cal = seasonCalendar(2026);
    const id = d1.at(-1)!.id;
    const pts = () => { const p = runPoll(w, st, 'coaches', cal.opening); return [...p.entries, ...p.others].find((e) => e.teamId === id)?.points ?? 0; };
    const without = pts();
    userOf(w)!.ballot = [id, ...d1.slice(0, 24).map((t) => t.id)];
    expect(pts() - without).toBe(25);
  });
  it('pulls players your philosophy is built for', () => {
    const w = fresh();
    const t = userTeam(w)!;
    const u = userOf(w)!;
    const star = Object.values(w.players).find((p) => p.status === 'hs' && p.stars === 5)!;
    const plain = coachPull(w, t, star);
    u.philosophy.recruiting = 'stars';
    expect(coachPull(w, t, star)).toBeGreaterThan(plain);
    expect(coachPull(w, w.teams.duke, star)).toBe(0);
  });
});

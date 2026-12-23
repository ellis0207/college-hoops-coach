import { useEffect, useRef } from 'react';
import { SchoolPicker } from './SchoolPicker';
import { GamePage } from './screens/Game';
import { autosave } from '../save/saves';
import { useGame, type Route } from './store';
import { usePrefs } from './prefs';
import { teamTheme } from './theme';
import { TutorialCard } from './tutorial/TutorialCard';
import { SettingsPage } from './screens/Settings';
import { Ticker } from './screens/Ticker';
import { CoachPage, ConferencePage, Home, PlayerPage, TeamPage } from './screens/World';
import { RecruitingPage } from './roster/Recruiting';
import { PortalPage } from './roster/Portal';
import { MyTeamPage } from './roster/MyTeam';
import { DraftPage } from './roster/Draft';
import { TalkBox } from './roster/TalkBox';
import { MediaPage } from './media/Media';
import { PressBox } from './media/PressBox';
import { SceneBox } from './career/SceneBox';
import { CreatePage } from './career/Create';
import { CareerPage } from './career/Career';
import { JobsPage } from './career/Jobs';
import { StaffPage } from './career/Staff';
import { ProgramPage } from './career/Program';
import { SavesPage } from './screens/Saves';
import { LivePage } from './screens/Live';
import { StrategyPage } from './screens/Strategy';
import { BoxPage, ClockBar, InboxPage, OfficePage, RankingsPage, ScoresPage, StatsPage, TourneysPage, unreadCount } from './screens/Season';

const NAV: { label: string; route: Route }[] = [
  { label: 'Office', route: { page: 'office' } },
  { label: 'Inbox', route: { page: 'inbox' } },
  { label: 'My team', route: { page: 'myteam' } },
  { label: 'Strategy', route: { page: 'strategy' } },
  { label: 'Recruiting', route: { page: 'recruiting' } },
  { label: 'Transfer portal', route: { page: 'portal' } },
  { label: 'Staff', route: { page: 'staff' } },
  { label: 'Program', route: { page: 'program' } },
  { label: 'Career', route: { page: 'career' } },
  { label: 'Jobs', route: { page: 'jobs' } },
  { label: 'Scoreboard', route: { page: 'scores' } },
  { label: 'Rankings', route: { page: 'rankings' } },
  { label: 'Tournaments', route: { page: 'tourneys' } },
  { label: 'Stats', route: { page: 'stats' } },
  { label: 'Conferences', route: { page: 'home' } },
  { label: 'Play a game', route: { page: 'game' } },
  { label: 'NBA Draft', route: { page: 'draft' } },
  { label: 'Media', route: { page: 'media' } },
  { label: 'Save and load', route: { page: 'saves' } },
  { label: 'Settings', route: { page: 'settings' } },
];

const AUTOSAVE_MS = 5 * 60 * 1000;

export function Shell() {
  const { world, route, go, back, history, saveName, live } = useGame();
  const teamColors = usePrefs((p) => p.teamColors);
  const textSize = usePrefs((p) => p.textSize);
  useGame((s) => s.tick);
  const unread = unreadCount(world!.seasonState);
  const waiting = world!.seasonState?.followTeamId ? world!.teams[world!.seasonState.followTeamId].program?.pending.length ?? 0 : 0;

  const me = world!.career?.user;
  // Pages that need a team or a coach only show once you have one.
  const nav = NAV.filter((n) => !(world!.tutorial && n.route.page === 'saves')).filter((n) => (me ? me.status === 'employed' || !['myteam', 'strategy', 'recruiting', 'portal', 'staff', 'program'].includes(n.route.page) : !['staff', 'program', 'career', 'jobs'].includes(n.route.page)));
  const meetings = me?.scenes.length ?? 0;
  const asked = me ? world!.press?.pressers.length ?? 0 : 0;
  const talks = me?.jobs.filter((j) => j.stage !== 'waiting').length ?? 0;

  // Autosave every few minutes while a world is open.
  useEffect(() => {
    if (world?.tutorial) return;
    const t = setInterval(() => world && autosave(world, saveName).catch(() => {}), AUTOSAVE_MS);
    return () => clearInterval(t);
  }, [world, saveName]);

  useEffect(() => { window.scrollTo(0, 0); }, [route]);

  // Alt+Left goes back, like a browser.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.altKey && e.key === 'ArrowLeft') back(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [back]);

  return (
    <div className={textSize === 'large' ? 'shell big-text' : 'shell'} style={teamColors ? teamTheme(world!, route) : undefined}>
      <nav className="rail" aria-label="Main">
        <div className="rail-brand">College Hoops Coach</div>
        <div className="rail-season">{world!.season}-{String((world!.season + 1) % 100).padStart(2, '0')}</div>
        <ul>
          {live && !live.result && <li><button className={route.page === 'live' ? 'on live-nav' : 'live-nav'} onClick={() => go({ page: 'live' })}>Live game</button></li>}
          {!me && <li><button className={route.page === 'create' ? 'on' : ''} onClick={() => go({ page: 'create' })}>Create your coach</button></li>}
          {nav.map((n) => (
            <li key={n.label}>
              <button className={route.page === n.route.page ? 'on' : ''} onClick={() => go(n.route)}>
                {n.label}{n.route.page === 'inbox' && unread ? <span className="rail-count">{unread}</span> : null}
                {n.route.page === 'career' && meetings ? <span className="rail-count" title="People waiting to meet with you">{meetings}</span> : null}
                {n.route.page === 'media' && asked ? <span className="rail-count" title="Reporters waiting for you">{asked}</span> : null}
                {n.route.page === 'jobs' && talks ? <span className="rail-count" title="Schools waiting on you">{talks}</span> : null}
                {n.route.page === 'myteam' && waiting ? <span className="rail-count" title="Players waiting to talk">{waiting}</span> : null}
              </button>
            </li>
          ))}
        </ul>
        <TeamSearch />
        <div className="rail-save">{saveName}</div>
      </nav>
      <main className="main">
        <ClockBar />
        <Ticker />
        {history.length > 0 && <button className="back" onClick={back}>Back</button>}
        <Page route={route} />
      </main>
      <TalkBox />
      <SceneBox />
      <PressBox />
      {world!.tutorial && <TutorialCard key={world!.tutorial} />}
    </div>
  );
}

function Page({ route }: { route: Route }) {
  switch (route.page) {
    case 'office': return <OfficePage />;
    case 'inbox': return <InboxPage />;
    case 'scores': return <ScoresPage key={route.day ?? 'today'} day={route.day} />;
    case 'rankings': return <RankingsPage key={route.tab ?? 'ap'} tab={route.tab} />;
    case 'tourneys': return <TourneysPage key={route.id ?? 'list'} id={route.id} />;
    case 'stats': return <StatsPage />;
    case 'box': return <BoxPage gameId={route.gameId} />;
    case 'live': return <LivePage />;
    case 'strategy': return <StrategyPage tab={route.tab} />;
    case 'home': return <Home />;
    case 'conference': return <ConferencePage id={route.id} />;
    case 'team': return <TeamPage id={route.id} />;
    case 'player': return <PlayerPage id={route.id} />;
    case 'coach': return <CoachPage id={route.id} />;
    case 'recruiting': return <RecruitingPage key={route.tab ?? 'board'} tab={route.tab} />;
    case 'portal': return <PortalPage />;
    case 'myteam': return <MyTeamPage key={route.tab ?? 'roster'} tab={route.tab} />;
    case 'draft': return <DraftPage />;
    case 'create': return <CreatePage />;
    case 'career': return <CareerPage key={route.tab ?? 'now'} tab={route.tab} />;
    case 'jobs': return <JobsPage key={route.tab ?? 'talks'} tab={route.tab} />;
    case 'staff': return <StaffPage />;
    case 'program': return <ProgramPage key={route.tab ?? 'budget'} tab={route.tab} />;
    case 'media': return <MediaPage key={route.tab ?? 'headlines'} tab={route.tab} />;
    case 'saves': return <SavesPage />;
    case 'settings': return <SettingsPage />;
    case 'game': return <GamePage homeId={route.homeId} />;
  }
}

/** Find any of the 1,500+ programs by name, nickname or city. Press / to jump here. */
function TeamSearch() {
  const { go } = useGame();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') { e.preventDefault(); input.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="rail-search">
      <SchoolPicker inputRef={input} placeholder="Find a school  /" label="Find a school" onPick={(id) => { go({ page: 'team', id }); input.current?.blur(); }} />
    </div>
  );
}

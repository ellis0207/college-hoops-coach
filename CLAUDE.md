# Notes for Claude

- Ellis directs; Claude writes the code. Keep planning docs (General Plan, Mechanics List sheet) in sync: mark Mechanics List rows In progress / Built as work lands.
- Never show hidden values (ratings, potential, coach skills, prestige, fan mood, job security) as numbers or meters in the UI. Use `src/core/describe.ts`.
- Real data stays in `data/real/` files. Generated people (players, media, assistants) are fictional; avoid generating names of famous real players.
- All randomness goes through `Rng` (seeded). Use `rng.fork(label)` for a new subsystem so added draws don't shift other systems.
- The 3D court never decides anything. If a play needs to look different, change `src/court3d/script.ts`; if it needs to go differently, change the sim.
- A slider at its realistic step must leave results exactly as they were. Browser settings live in `src/ui/prefs.ts`; world settings in `src/core/options.ts`.
- Run `npm test` and `npx tsc -b` before pushing. Work on a branch and open a PR for Ellis to review.
- en.wikipedia.org is blocked by the container proxy; WebFetch can read it for data checks.

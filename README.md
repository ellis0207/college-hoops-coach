# College Hoops Coach

A deep, realistic men's college basketball coaching career sim that runs in a desktop browser.
Personal hobby project. Planning docs live in the Claude project (General Plan, Mechanics List).

## Run it

```bash
npm install
npm run dev      # open the printed localhost URL
# with the dev server running, /lab.html shows any 3D game moment (see src/court3d/lab.ts)
npm test         # data checks, world generation, saves, hidden-rating guard
npm run build    # production build into dist/
```

## Where things live

| Path | What it is |
| --- | --- |
| `data/real/` | Real-world data (schools, conferences, arenas, head coaches, coach face presets) as pipe-separated files. Swap or strip these to remove real references. |
| `data/names/` | Name pools for generated people. |
| `src/core/` | World types, seeded RNG, and `describe.ts`, which turns hidden values into words, and `options.ts`, the difficulty presets and sliders. |
| `src/gen/` | Generators: players, coaches, staff, admins, media, high schools, faces, the whole world. |
| `src/roster/` | Roster building: recruiting, transfer portal, contracts and pay, morale and promises, player talks, development, the NBA Draft, contract bonuses, visas and waivers. `tick.ts` runs it all day by day. |
| `src/career/` | Coaching career: creating your coach, the coaching carousel, contracts and offers, staff, the athletic department, meetings, legacy and the Hall of Fame, achievements and challenges (`feats.ts`). `tick.ts` runs it day by day; `effects.ts` is where it touches games and recruiting. |
| `src/media/` | Headlines, press conferences, the social feed, awards, rivalries, coach relationships, storylines and reputations. `tick.ts` runs it day by day; `lines.ts` and `questions.ts` hold the writing. |
| `src/league/` | The changing sport: realignment, the rulebook, programs coming and going, NCAA cases and penalties. |
| `src/court3d/` | The 3D telecast: `script.ts` turns play-by-play into movement, `body.ts` shapes and dresses each person, `rig.ts` moves them, `scene.ts` the arena and cameras, `mood.ts` decides what the crowd feels and when, `fans.ts` and `crowd.ts` act it out in the stands, and `sound.ts` plays it. It only reads what the sim did, and loads the first time a game needs it. |
| `src/tutorial/` | Tutorial lessons. Each one builds a throwaway world. |
| `src/save/` | IndexedDB save slots, autosave, file export and import, CSV export. |
| `src/worker/` | World generation in a Web Worker. |
| `src/ui/` | React screens. |

## Rules the code follows

- **Hidden truth, visible signals.** Ratings, potential, skills, prestige and moods are stored as numbers but the UI never prints them. Go through `src/core/describe.ts`. A test fails if those descriptions ever contain digits.
- **Data-driven and swappable.** No code names a specific school or coach.
- **Seeded.** A world seed always produces the same world.

## Where the 3D people come from

The bodies, hair, clothes and skin are built with [MPFB](https://static.makehumancommunity.org/mpfb.html) from MakeHuman's CC0 assets (`scripts/people/build_people.py`, and `build_fans.py` for the crowd). The motion comes from the CMU Graphics Lab Motion Capture Database, mocap.cs.cmu.edu, which was created with funding from NSF EIA-0196217 (`scripts/people/clips.mjs`). Both scripts are run by hand; the game only loads what they wrote to `src/court3d/people/`.

The crowd noise is cut from CC0 recordings on [Freesound](https://freesound.org) by `scripts/sound/build_crowd.py`, also run by hand. By sound number: phillyfan972 (412160, 412161); mglennsound (678544, 678541, 678542, 678543, 678539); HowardV (264378); craigsmith (486190); FoolBoyMedia (397434); noah0189 (264499); Hann90 (518048); adegenerate (71224); ShangusBurger (763807, 763881, 763882, 763816, 763815, 763829, 763830, 763827, 763828, 763865, 763867, 763875, 763876, 763889, 763911, 763909, 763891).

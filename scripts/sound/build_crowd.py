"""
Cuts the arena's sounds from free recordings. Run by hand, in the background, when they need to change:

  blender -b --python-exit-code 1 --python scripts/sound/build_crowd.py -- <folder of recordings> src/court3d/audio

Blender is only here because it reads and writes sound and comes with numpy. The recordings are CC0 files from
freesound.org, named <id>.mp3; every id is in the code below and credited in the README. Small groups are layered into
big ones and set in the echo of an arena. The chants are built from a crowd holding single vowels.
"""
import aud, json, os, sys
import numpy as np

SRC, OUT = [os.path.abspath(p) for p in sys.argv[sys.argv.index('--') + 1:][:2]]
R = 44100
rng = np.random.default_rng(11)
seen = {}
def take(i, a=0, b=None):
    """Part of a recording in seconds, as stereo at our rate."""
    if i not in seen:
        s = aud.Sound(os.path.join(SRC, f'{i}.mp3')); r = s.specs[0]; x = s.data().astype(np.float64); x = np.repeat(x, 2, 1) if x.shape[1] == 1 else x[:, :2]
        seen[i] = x if r == R else speed(x, r / R)
    return seen[i][int(a * R):None if b is None else int(b * R)].copy()
def speed(x, k):
    """Play faster (k > 1, higher) or slower."""
    t = np.arange(0, len(x) - 1, k); return np.stack([np.interp(t, np.arange(len(x)), x[:, c]) for c in (0, 1)], 1)
def eq(x, points):
    """Gain in dB at a few frequencies, straight lines between."""
    n = len(x); f = np.fft.rfftfreq(n, 1 / R); g = 10 ** (np.interp(np.log(f + 1), np.log([p[0] for p in points]), [p[1] for p in points]) / 20)
    return np.fft.irfft(np.fft.rfft(x, axis=0) * g[:, None], n, axis=0)
def env(x, *points):
    """Shape loudness: (seconds, gain) pairs."""
    t = np.arange(len(x)) / R; return x * np.interp(t, [p[0] for p in points], [p[1] for p in points])[:, None]
def rms(x): return np.sqrt((x ** 2).mean()) + 1e-12
def loud(x): k = int(.25 * R); return max(rms(x[i:i + k]) for i in range(0, max(1, len(x) - k), k // 2))
def level(x, db): return x * 10 ** (db / 20) / loud(x)
def place(out, x, at, g=1.0, pan=0.0):
    i = int(at * R); n = min(len(x), len(out) - i)
    if n > 0: out[i:i + n] += x[:n] * g * np.array([np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)]) * 1.414
def many(x, n, late, bend, length=None):
    """Turn one group into n groups around the building: each a little late, a little higher or lower, somewhere else."""
    out = np.zeros((int((length or len(x) / R + late) * R), 2))
    for k in range(n):
        y = speed(x, 2 ** (rng.normal(0, bend) / 12)); y = y[:, ::-1] if k % 2 else y
        place(out, y, 0 if k == 0 else rng.uniform(0, late), rng.uniform(.6, 1), rng.uniform(-.8, .8))
    return out / np.sqrt(n)
def hall(sec=1.9):
    n = int(sec * 1.2 * R); t = np.arange(n) / R; h = np.zeros((n, 2))
    for lo, hi, life in ((60, 400, 1.15), (400, 1800, 1.0), (1800, 5000, .62), (5000, 12000, .3)):
        w = np.fft.rfft(rng.normal(size=(n, 2)), axis=0); f = np.fft.rfftfreq(n, 1 / R); w[(f < lo) | (f >= hi)] = 0; h += np.fft.irfft(w, n, axis=0) * np.exp(-6.9 * t / (sec * life))[:, None]
    h *= np.clip(t / .018, 0, 1)[:, None]; return h / np.sqrt((h ** 2).sum(0))
HALL = hall()
def room(x, wet=.5, loop=False, tail=1.4):
    """The echo of the building. A loop echoes into its own start."""
    n = len(x) if loop else len(x) + int(tail * R); m = n if loop else n + len(HALL)
    h = np.zeros((m, 2)); q = min(m, len(HALL)); h[:q] = HALL[:q]; w = np.fft.irfft(np.fft.rfft(x, m, axis=0) * np.fft.rfft(h, axis=0), m, axis=0)[:n]
    d = np.zeros((n, 2)); d[:len(x)] = x; return d * (1 - wet * .5) + w * wet
def ring(x, sec, over=1.5):
    """Make a loop: the end fades into the start."""
    n, o = int(sec * R), int(over * R); x = x[:n + o]; u = np.sin(np.linspace(0, np.pi / 2, o))[:, None]; y = x[:n].copy(); y[:o] = y[:o] * u + x[n:n + o] * u[::-1]; return y
def fit(x, sec):
    """Repeat a short loopable take until it is long enough."""
    while len(x) < sec * R: o = int(.6 * R); u = np.sin(np.linspace(0, np.pi / 2, o))[:, None]; x = np.concatenate([x[:-o], x[-o:] * u[::-1] + x[:o] * u, x[o:]])
    return x[:int(sec * R)]
def even(x, k=.85, sec=1.2):
    """Take the slow ups and downs out of a loop, so nobody hears it come round again."""
    n = int(sec * R); e = np.concatenate([x[-n:], x, x[:n]]); c = np.cumsum(np.concatenate([[0], (e ** 2).mean(1)])); m = np.sqrt((c[n:] - c[:-n]) / n)[n // 2:n // 2 + len(x)]
    return x * ((m.mean() / m) ** k)[:, None]
def fade(x, a=.01, b=.4): return env(x, (0, 0), (a, 1), (len(x) / R - b, 1), (len(x) / R, 0))
CUT = [(20, -40), (90, -18), (170, 0), (20000, 0)]

files = {}
def save(name, x, db, loop=False, rate=96):
    """Loops get a little of their own start and end on each side, because MP3 pads silence onto files."""
    x = level(x, db); x = np.tanh(x * 1.05) / 1.05; pad = int(.15 * R)
    y = np.concatenate([x[-pad:], x, x[:pad]]) if loop else x
    p = os.path.join(OUT, name + '.mp3')
    aud.Sound.buffer(y.astype(np.float32), R).write(p, rate=R, channels=2, format=aud.FORMAT_FLOAT32, container=aud.CONTAINER_MP3, codec=aud.CODEC_MP3, bitrate=rate * 1000)
    files[name] = {'sec': round(len(x) / R, 4), **({'loop': True, 'pad': .15} if loop else {})}; print(name, f'{len(x) / R:.1f}s', os.path.getsize(p) // 1024, 'KB peak', round(float(np.abs(y).max()), 2))

# ---- the building between plays, from half asleep to on its feet ----
L = 14
big = eq(take(412160, .5, 26), CUT)
save('calm', even(room(ring(eq(level(take(412161, 26.5, 43), -26), [(20, -60), (180, -30), (330, 0), (20000, 0)]) + eq(level(many(take(486190, 1.5, 23), 3, 3, .6, 17), -27), [(20, -40), (150, 0), (900, 0), (4000, -6), (20000, -14)])[:int(16.5 * R)], L), .3, True)), -31, True)
save('busy', even(room(ring(level(fit(eq(take(412161, 47.5, 59.4), CUT), 16), -23) + level(many(fit(take(678544, 0, 20), 16), 4, 2, .7, 16), -32), L), .3, True)), -25, True)
save('roar', even(room(ring(level(big[:int(16 * R)], -18) + level(many(fit(eq(take(763829, 1.4, 11.8), CUT), 16), 6, 1.5, 1.2, 16), -26) + level(many(take(678544, 0, 17), 5, 1.5, .9, 16), -28), L), .35, True)), -15, True)
boo = many(fit(take(763807, 1.6, 9.5), 12), 7, 1.2, 1.3, 11) + many(level(fit(take(264378, .5, 14), 12), -16), 5, 1.2, 1.1, 11) + many(level(take(678539, 0, 12), -17), 3, 1, .8, 11)
save('boo', even(room(ring(eq(boo, CUT), 9), .45, True)), -17, True)

# ---- reactions ----
start = lambda i, a, b: fade(eq(take(i, a, b), CUT), .015, .5)
def swell(parts, sec, wet=.45):
    out = np.zeros((int(sec * R), 2))
    for x, at, db in parts: place(out, level(x, db), at)
    return room(out, wet)
wave = lambda a, b, g: fade(big[int(a * R):int(b * R)], .22, g)
save('cheer1', swell([(many(start(763830, 0, 2.6), 9, .3, 1.5), 0, -17), (many(start(678541, .1, 3), 6, .35, 1), 0, -20), (env(wave(2, 5, 1.6), (0, 0), (.25, 1), (1, .8), (3, 0)), 0, -19)], 3.2), -17)
save('cheer2', swell([(many(start(763828, .85, 4.2), 7, .3, 1.3), 0, -18), (many(start(678543, 1.8, 5), 6, .4, .8), 0, -20), (env(wave(9, 12.4, 1.8), (0, 0), (.3, 1), (1, .8), (3.4, 0)), 0, -19)], 3.6), -17)
save('erupt1', swell([(many(start(763827, .55, 2.4), 10, .18, 1.6), 0, -15), (many(start(763816, 1.2, 7.4), 7, .4, 1.4), .12, -17), (many(start(397434, .8, 7.4), 3, .4, .7), .1, -19), (env(wave(1, 7.6, 3), (0, 0), (.3, 1), (3, .9), (6.6, 0)), 0, -15)], 6.8, .5), -13)
save('erupt2', swell([(many(start(763828, .8, 3.4), 10, .18, 1.6), 0, -15), (many(start(763815, 1.2, 7.2), 7, .4, 1.4), .1, -17), (many(start(763829, 1, 7.2), 6, .3, 1.8), .05, -18), (env(wave(12, 18.6, 3), (0, 0), (.3, 1), (3, .9), (6.6, 0)), 0, -15)], 6.8, .5), -13)
save('groan1', swell([(many(start(763876, .85, 2.5), 11, .28, 1.4), 0, -15), (many(start(264499, 13.8, 15.9), 6, .25, 1.6), .02, -19)], 2.5, .55), -18)
save('groan2', swell([(many(start(264499, 2.1, 4.3), 8, .28, 1.5), 0, -16), (many(start(763881, 4.2, 6.2), 8, .2, 1.3), .05, -17)], 2.5, .55), -18)
save('gasp', swell([(many(start(763867, .4, 1.5), 8, .1, 1.3), 0, -17), (many(start(763865, .45, 1.7), 9, .12, 1.4), 0, -17), (many(start(763875, .4, 1.9), 5, .16, 1.2), .02, -20)], 1.7, .5), -19)
save('ooh', swell([(many(start(763875, .4, 2.3), 10, .16, 1.5), 0, -15), (many(start(264499, 5.9, 7.7), 8, .14, 1.5), 0, -16), (many(start(763827, .55, 2.2), 6, .12, 1.4), .03, -18)], 2.2, .5), -16)
up = many(eq(take(763882, 3.6, 7.0), CUT), 8, .4, 1.3); save('rise', room(env(up, (0, 0), (1.2, .4), (2.6, 1), (3.3, 1), (3.8, 0))[:int(3.6 * R)], .4, tail=.6), -19)
save('applause', swell([(many(start(763815, 5, 9.5), 7, .4, .8), 0, -18), (many(start(678542, 11, 16), 6, .5, .8), 0, -19)], 5), -19)

# ---- chants: one loop each, cut to the beats in mood.ts and fans.ts ----
T = 2.4
hold = lambda i, a, b: eq(take(i, a, b), [(20, -40), (120, -6), (400, 0), (900, 3), (3500, 5), (9000, 0), (20000, -8)])
EE, EH, AH, OH = hold(763889, 1.6, 5.4), hold(763911, 2.2, 6.3), hold(763909, 1.9, 6.3), hold(763891, 1.9, 6.3)
def band(n, lo, hi): w = np.fft.rfft(rng.normal(size=(n, 2)), axis=0); f = np.fft.rfftfreq(n, 1 / R); w *= (np.clip((f - lo) / (lo * .25), 0, 1) * np.clip((hi - f) / (hi * .2), 0, 1))[:, None]; y = np.fft.irfft(w, n, axis=0); return y / rms(y)
def said(vowel, sec, semis, slide=0.0, a=.03, b=.09):
    """One group says a vowel: a slice of the held note, moved to its own pitch, falling a little as shouts do."""
    n = int(sec * R); r = 2 ** ((semis + rng.normal(0, .55) + (rng.choice([0, 12, -12], p=[.72, .14, .14]))) / 12); bend = 2 ** (np.linspace(0, slide, n) / 12); t = np.cumsum(r * bend); t += rng.uniform(0, max(1, len(vowel) - t[-1] - 2)); t = np.minimum(t, len(vowel) - 2)
    y = np.stack([np.interp(t, np.arange(len(vowel)), vowel[:, c]) for c in (0, 1)], 1); y /= rms(y); return env(y, (0, 0), (a, 1), (sec - b, .85), (sec, 0))
def noise(sec, lo, hi, a, b): return env(band(int(sec * R), lo, hi), (0, 0), (a, 1), (max(a, sec - b), .8), (sec, 0))
low = lambda x, hz: eq(x, [(20, -10), (150, 0), (hz, 0), (hz * 2, -26), (20000, -60)])
def defense():
    x = np.zeros((int(T * 2 * R), 2)); beat = T / 4
    for _ in range(46):
        d, p, g = max(0, rng.normal(.03, .024)), rng.uniform(-.85, .85), rng.uniform(.5, 1)
        # DEE
        place(x, noise(.03, 2200, 6500, .003, .02), d, g * .5, p); place(x, said(EE, .47, 3.2, -.8, .015, .08), d + .018, g, p)
        # FENSE
        q = beat + d
        place(x, noise(.11, 1500, 9000, .05, .03), q - .085, g * .34, p); place(x, said(EH, .30, .4, -1.2, .02, .05), q, g * 1.15, p); place(x, low(said(EH, .11, -.4, -.4, .02, .04), 330), q + .27, g * .9, p); place(x, noise(.17, 4200, 9800, .03, .08), q + .35, g * .42, p)
    return x
def airball():
    x = np.zeros((int(T * 2 * R), 2))
    for _ in range(46):
        d, p, g = max(0, rng.normal(.05, .035)), rng.uniform(-.85, .85), rng.uniform(.5, 1)
        a = said(EH, .92, 0, 0, .06, .16); place(x, env(a, (0, 1), (.5, 1), (.92, .3)), d, g, p); place(x, env(low(said(AH, .5, 0, 0, .2, .1), 1300), (0, 0), (.3, 1), (.5, .6)), d + .44, g * .9, p)
        q = 1.02 + d; place(x, noise(.02, 150, 900, .002, .015), q, g * .6, p); place(x, said(AH, .85, -3, 0, .02, .25), q + .01, g * .8, p); place(x, said(OH, .95, -3, 0, .02, .3), q + .01, g * .8, p)
    return x
def clap(x, at, people, spread, g=1.0):
    for _ in range(people): n = .05; y = env(band(int(n * R), rng.uniform(700, 1100), rng.uniform(2400, 4200)), (0, 0), (.0015, 1), (.009, .35), (n, 0)); place(x, y, max(0, at + rng.normal(0, spread)), g * rng.uniform(.4, 1), rng.uniform(-.9, .9))
def stomp(x, at, g=1.0):
    n = int(.3 * R); t = np.arange(n) / R
    for _ in range(14): f = rng.uniform(55, 88); y = np.sin(2 * np.pi * (f * t + 9 * (1 - np.exp(-t * 28)))) * np.exp(-t * 17); place(x, np.stack([y, y], 1), max(0, at + abs(rng.normal(0, .014))), g * .5, rng.uniform(-.8, .8))
def wrap(x): n = int(T * R); return x[:n] + x[n:2 * n]
x = level(defense(), -15); c = np.zeros_like(x)
for k in (2, 3): clap(c, k * T / 4, 170, .015); stomp(c, k * T / 4, 2.2)
save('defense', room(wrap(x + level(c, -17)), .42, True), -15, True)
save('airball', room(wrap(level(airball(), -15)), .45, True), -15, True)
c = np.zeros((int(T * 2 * R), 2))
for k in (0, .25, .5, .625, .75): clap(c, k * T, 220, .013); stomp(c, k * T, 1.3)
save('claps', room(wrap(level(c, -16)), .35, True), -17, True)

# ---- the floor ----
save('swish', fade(eq(take(518048, 5.02, 5.42), [(20, -30), (200, -10), (700, 0), (20000, 2)]), .004, .15), -14, rate=80)
sq = take(71224); e = np.convolve(np.abs(sq).max(1), np.ones(900) / 900, 'same'); spots = []; i = int(3 * R)
while i < len(sq) - R // 2 and len(spots) < 6:
    if e[i] > .09: a = max(0, i - 500); spots.append(level(fade(eq(sq[a:a + int(.26 * R)], [(20, -60), (700, -20), (1500, 0), (20000, 0)]), .004, .1), -15)); i += int(.4 * R)
    else: i += 200
save('squeaks', np.concatenate([np.concatenate([s, np.zeros((int(.3 * R) - len(s), 2))]) for s in spots]), -15, rate=80); print('squeaks', len(spots))
json.dump(files, open(os.path.join(OUT, 'sounds.json'), 'w'), indent=1); print('done')

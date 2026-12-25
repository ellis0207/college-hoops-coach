"""
Cuts the arena's sounds from free recordings. Run by hand, in the background, when they need to change:

  blender -b --python-exit-code 1 --python scripts/sound/build_crowd.py -- <folder of recordings> src/court3d/audio [names]

With names (defense, boo ...) only those files are written, and the rest stay exactly as they are.

Blender is only here because it reads and writes sound and comes with numpy. The recordings are CC0 files from
freesound.org, named <id>.mp3; every id is in the code below and credited in the README. Small groups are layered into
big ones and set in the echo of an arena. "Air ball" is built from a crowd holding single vowels;
"de-fense" is shouted by a hundred made-up voices over a real crowd shaped to the same word.
"""
import aud, json, os, sys
import numpy as np

ARGS = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT = [os.path.abspath(p) for p in ARGS[:2]]
ONLY = ARGS[2:]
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
    if ONLY and name not in ONLY: return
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
EH, AH, OH = hold(763911, 2.2, 6.3), hold(763909, 1.9, 6.3), hold(763891, 1.9, 6.3)
def band(n, lo, hi): w = np.fft.rfft(rng.normal(size=(n, 2)), axis=0); f = np.fft.rfftfreq(n, 1 / R); w *= (np.clip((f - lo) / (lo * .25), 0, 1) * np.clip((hi - f) / (hi * .2), 0, 1))[:, None]; y = np.fft.irfft(w, n, axis=0); return y / rms(y)
def said(vowel, sec, semis, slide=0.0, a=.03, b=.09):
    """One group says a vowel: a slice of the held note, moved to its own pitch, falling a little as shouts do."""
    n = int(sec * R); r = 2 ** ((semis + rng.normal(0, .55) + (rng.choice([0, 12, -12], p=[.72, .14, .14]))) / 12); bend = 2 ** (np.linspace(0, slide, n) / 12); t = np.cumsum(r * bend); t += rng.uniform(0, max(1, len(vowel) - t[-1] - 2)); t = np.minimum(t, len(vowel) - 2)
    y = np.stack([np.interp(t, np.arange(len(vowel)), vowel[:, c]) for c in (0, 1)], 1); y /= rms(y); return env(y, (0, 0), (a, 1), (sec - b, .85), (sec, 0))
def noise(sec, lo, hi, a, b): return env(band(int(sec * R), lo, hi), (0, 0), (a, 1), (max(a, sec - b), .8), (sec, 0))
low = lambda x, hz: eq(x, [(20, -10), (150, 0), (hz, 0), (hz * 2, -26), (20000, -60)])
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
save('airball', room(wrap(level(airball(), -15)), .45, True), -15, True)
c = np.zeros((int(T * 2 * R), 2))
for k in (0, .25, .5, .625, .75): clap(c, k * T, 220, .013); stomp(c, k * T, 1.3)
save('claps', room(wrap(level(c, -16)), .35, True), -17, True)

# "DE-FENSE" is shouted, not sung: everyone at their own rough pitch, sliding down, never holding a note.
SHAPES = {  # where a mouth rings (Hz), and how loud the sound is
    'd': ((300, 1750, 2700, 3500), .25), 'ee': ((430, 2300, 2950, 3650), 1.1), 'ee2': ((450, 2200, 2850, 3600), .9),
    'f': ((500, 1500, 2500, 3500), 0), 'eh': ((690, 1780, 2550, 3550), 1.15), 'eh2': ((640, 1700, 2500, 3500), .9), 'n': ((300, 1450, 2450, 3400), .42), 's': ((350, 1700, 2600, 3500), 0),
}
WORD = [(0, 'd'), (.035, 'ee'), (.36, 'ee2'), (.43, 'f'), (.575, 'f'), (.615, 'eh'), (.82, 'eh2'), (.9, 'n'), (.975, 'n'), (1.01, 's'), (1.2, 's')]
WIDE = (110, 150, 210, 300)
def mouth(t):
    k = [w[0] for w in WORD]; return np.stack([np.interp(t, k, [SHAPES[w[1]][0][j] for w in WORD]) for j in range(4)]), np.interp(t, k, [SHAPES[w[1]][1] for w in WORD])
def rings(f, F, size=1.0):
    """How much a mouth of this shape passes at f."""
    g = 1.0
    for j in range(4): c = F[j] * size; g = g * c * c / np.sqrt((c * c - f * f) ** 2 + (WIDE[j] * 1.25 * f) ** 2)
    return g * (1 + .9 * np.clip((F[1] - 1800) / 400, 0, 1) * np.clip((f - 1300) / 500, 0, 1))
def shouter(sec=1.24):
    n = int(sec * R); t = np.arange(n) / R; q = np.arange(0, sec, .005); F, A = mouth(q)
    man = rng.random() < .8; size = rng.normal(.98, .05) if man else rng.normal(1.14, .05); f0 = 152 * 2 ** (rng.normal(0, 3.6) / 12) if man else 255 * 2 ** (rng.normal(0, 3) / 12)
    # Each syllable is thrown out high and falls away; the voice shakes and cracks.
    fall = rng.uniform(3, 7); tune = np.interp(q, [0, .08, .45, .58, .66, 1.0, 1.24], [0, rng.uniform(1.5, 4), -fall * .5, 0, rng.uniform(-1, 1.5), -fall, -fall])
    shake = np.convolve(rng.normal(size=len(q) + 8), np.ones(9) / 3, 'valid') * rng.uniform(.25, .6); hz = np.interp(t, q, f0 * 2 ** ((tune + shake) / 12)); ph = 2 * np.pi * np.cumsum(hz) / R; y = np.zeros(n)
    for k in range(1, int(5200 / f0) + 1): fk = np.interp(q, t[::220], hz[::220]) * k; y += np.interp(t, q, rings(fk, F, size) * k ** -.4) * np.sin(ph * k + rng.uniform(0, 6.28))
    # A strained throat: every other pulse is weaker, and there is breath in it.
    y *= 1 + rng.uniform(.2, .6) * np.sin(ph / 2 + 1) + .35 * np.convolve(rng.normal(size=n), np.ones(90) / 9.5, 'same')
    y = np.tanh(1.6 * y / rms(y)) * np.interp(t, q, A); return y / rms(y)
def shaped(x, sec=1.24):
    """Real crowd noise pushed through the same mouth shapes, a moment at a time."""
    n = int(sec * R); N = 1024; h = N // 4; w = np.hanning(N); f = np.fft.rfftfreq(N, 1 / R) + 1; pad = np.concatenate([x[:n + N]]); S = [np.fft.rfft(pad[i:i + N] * w[:, None], axis=0) for i in range(0, n, h)]
    flat = np.sqrt(np.mean([np.abs(z) ** 2 for z in S], 0)).mean(1); flat = np.convolve(flat, np.ones(9) / 9, 'same') + 1e-9; out = np.zeros((n + N, 2)); hiss = np.clip((f - 3500) / 1500, 0, 1) * np.clip((11000 - f) / 2500, 0, 1); puff = np.clip((f - 900) / 900, 0, 1) * np.clip((9000 - f) / 3000, 0, 1)
    for i, z in zip(range(0, n, h), S):
        t = i / R; F, A = mouth(np.array([t])); g = rings(f, F[:, 0]) * f ** -.05 * 1.6 * A[0]
        g = g + hiss * .55 * np.interp(t, [.93, 1.02, 1.12, 1.22], [0, 1, .8, 0]) + puff * .3 * np.interp(t, [.42, .47, .57, .61], [0, 1, 1, 0]) + puff * 1.1 * np.interp(t, [0, .012, .04], [1, 1, 0])
        out[i:i + N] += np.fft.irfft(z / flat[:, None] * g[:, None], N, axis=0) * w[:, None]
    return out[:n]
rng = np.random.default_rng(23)
x = np.zeros((int(T * 2 * R), 2)); voices = np.zeros_like(x); real = np.zeros_like(x)
for _ in range(110): y = shouter(); d = np.clip(rng.normal(.03, .02), 0, .09); place(voices, np.stack([y, y], 1), d, rng.lognormal(0, .45), rng.uniform(-.9, .9))
for i, a, b in ((763807, 1.6, 9.5), (763829, 1.4, 11.8), (763816, 2, 14), (264378, .5, 14)):
    src = fit(take(i, a, b), 12)
    for _ in range(5): j = int(rng.uniform(0, 9) * R); place(real, level(shaped(src[j:j + 2 * R]), -15), np.clip(rng.normal(.03, .02), 0, .09), 1, rng.uniform(-.6, .6))
x = level(voices, -16) + level(real, -17); c = np.zeros_like(x)
for k in (2, 3): clap(c, k * T / 4, 170, .015); stomp(c, k * T / 4, 2.2)
save('defense', room(wrap(level(eq(x, [(20, -40), (110, -8), (220, 0), (5000, 0), (12000, -4)]), -15) + level(c, -17)), .3, True), -15, True)

# ---- the floor ----
save('swish', fade(eq(take(518048, 5.02, 5.42), [(20, -30), (200, -10), (700, 0), (20000, 2)]), .004, .15), -14, rate=80)
sq = take(71224); e = np.convolve(np.abs(sq).max(1), np.ones(900) / 900, 'same'); spots = []; i = int(3 * R)
while i < len(sq) - R // 2 and len(spots) < 6:
    if e[i] > .09: a = max(0, i - 500); spots.append(level(fade(eq(sq[a:a + int(.26 * R)], [(20, -60), (700, -20), (1500, 0), (20000, 0)]), .004, .1), -15)); i += int(.4 * R)
    else: i += 200
save('squeaks', np.concatenate([np.concatenate([s, np.zeros((int(.3 * R) - len(s), 2))]) for s in spots]), -15, rate=80); print('squeaks', len(spots))
if ONLY: files = {**json.load(open(os.path.join(OUT, 'sounds.json'))), **files}
json.dump(files, open(os.path.join(OUT, 'sounds.json'), 'w'), indent=1); print('done')

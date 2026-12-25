"""
Builds the bodies, hair and clothes the 3D games use. Run by hand, in the background, when they need to change:

  blender -b --python scripts/people/build_people.py -- src/court3d/people

It needs Blender with the free MPFB add-on and MakeHuman's CC0 system assets installed in it. The output is a set of
meshes in one pose, how each changes between builds and faces, which bone moves what, and their textures. Everything
here comes from CC0 material, so the output has no license strings attached.
"""
import base64, json, math, os, sys
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService
from bl_ext.user_default.mpfb.services.locationservice import LocationService

OUT = os.path.abspath(sys.argv[sys.argv.index('--') + 1])
DATA = LocationService.get_user_data()
rng = np.random.default_rng(5)

# ---- bones: a lighter skeleton than the add-on's, with the four fingers moving together ----
BONES = [('pelvis', None), ('spine_01', 'pelvis'), ('spine_02', 'spine_01'), ('spine_03', 'spine_02'), ('neck_01', 'spine_03'), ('head', 'neck_01')]
for s in 'lr':
    BONES += [(f'clavicle_{s}', 'spine_03'), (f'upperarm_{s}', f'clavicle_{s}'), (f'lowerarm_{s}', f'upperarm_{s}'), (f'hand_{s}', f'lowerarm_{s}'), (f'fingersA_{s}', f'hand_{s}'), (f'fingersB_{s}', f'fingersA_{s}'), (f'thumb_{s}', f'hand_{s}'),
              (f'thigh_{s}', 'pelvis'), (f'calf_{s}', f'thigh_{s}'), (f'foot_{s}', f'calf_{s}'), (f'ball_{s}', f'foot_{s}')]
NAMES = [b[0] for b in BONES]
def slot(g):
    if g in NAMES: return NAMES.index(g)
    if g == 'Root': return 0
    side = g[-1]
    if g.startswith('thumb'): return NAMES.index(f'thumb_{side}')
    if g[:-5] in ('index', 'middle', 'ring', 'pinky'): return NAMES.index(('fingersA_' if '_01_' in g else 'fingersB_') + side)
    return None

# ---- the people to build: a base, and how far each dial moves him ----
def macro(**k):
    d = TargetService.get_default_macro_info_dict()
    d.update(gender=1.0, age=0.5, muscle=0.8, weight=0.44, proportions=0.85, height=0.62, race={'asian': 0.0, 'caucasian': 0.5, 'african': 0.5})
    d.update(k); return d
BODY = {
    'african': macro(race={'asian': 0.0, 'caucasian': 0.0, 'african': 1.0}), 'caucasian': macro(race={'asian': 0.0, 'caucasian': 1.0, 'african': 0.0}),
    'lean': macro(muscle=0.58, weight=0.3), 'heavy': macro(muscle=0.85, weight=0.78), 'soft': macro(muscle=0.45, weight=0.72), 'old': macro(age=0.82, muscle=0.6),
}
LR = lambda n: [f'l-{n}', f'r-{n}']
FACE = {
    'faceWide': [('head', 'head-scale-horiz-incr', .8), ('head', 'head-round', .5)], 'faceLong': [('head', 'head-oval', .7), ('head', 'head-scale-horiz-decr', .55), ('chin', 'chin-height-incr', .4)],
    'jawWide': [('chin', 'chin-width-incr', .8), ('head', 'head-square', .6), ('chin', 'chin-prominent-incr', .4)], 'jawSmall': [('chin', 'chin-width-decr', .7), ('head', 'head-invertedtriangular', .5), ('chin', 'chin-prominent-decr', .3)],
    'noseBig': [('nose', 'nose-scale-horiz-incr', .7), ('nose', 'nose-nostrils-width-incr', .5), ('nose', 'nose-volume-incr', .4)], 'noseSmall': [('nose', 'nose-scale-horiz-decr', .7), ('nose', 'nose-scale-depth-decr', .4), ('nose', 'nose-width1-decr', .5)],
    'mouthBig': [('mouth', 'mouth-scale-horiz-incr', .6), ('mouth', 'mouth-lowerlip-volume-incr', .5), ('mouth', 'mouth-upperlip-volume-incr', .5)], 'mouthSmall': [('mouth', 'mouth-scale-horiz-decr', .6), ('mouth', 'mouth-lowerlip-volume-decr', .4)],
    'eyesBig': [('eyes', n, .7) for n in LR('eye-scale-incr')] + [('eyes', n, .3) for n in LR('eye-trans-out')], 'eyesSmall': [('eyes', n, .5) for n in LR('eye-scale-decr')] + [('eyes', n, .4) for n in LR('eye-trans-in')],
    'earsBig': [('ears', n, .7) for n in LR('ear-scale-incr') + LR('ear-wing-incr')],
}
ASSETS = {'eyes': ('eyes', 'low-poly'), 'brows': ('eyebrows', 'eyebrow006'), 'hairShort': ('hair', 'short02'), 'hairSwept': ('hair', 'short04'), 'hairAfro': ('hair', 'afro01'), 'sneakers': ('clothes', 'shoes05'), 'dress': ('clothes', 'shoes04'), 'suit': ('clothes', 'male_elegantsuit01'), 'casual': ('clothes', 'male_casualsuit06')}

def coords(o):
    """Where the vertices are with every dial applied."""
    n = len(o.data.vertices)
    if not o.data.shape_keys:
        a = np.empty(n * 3); o.data.vertices.foreach_get('co', a); return a.reshape(-1, 3)
    kb = o.data.shape_keys.key_blocks
    base = np.empty(n * 3); kb[0].data.foreach_get('co', base); out = base.copy(); t = np.empty(n * 3)
    for k in kb[1:]:
        if k.value and not k.mute: k.data.foreach_get('co', t); out += (t - base) * k.value
    return out.reshape(-1, 3)

def weights(o):
    w = np.zeros((len(o.data.vertices), len(NAMES)))
    idx = {g.index: slot(g.name) for g in o.vertex_groups}
    for v in o.data.vertices:
        for g in v.groups:
            s = idx.get(g.group)
            if s is not None: w[v.index, s] += g.weight
    return w

def group(o, name):
    g = o.vertex_groups[name].index; a = np.zeros(len(o.data.vertices))
    for v in o.data.vertices:
        for q in v.groups:
            if q.group == g: a[v.index] = q.weight
    return a

def person(m, face=()):
    bpy.ops.wm.read_homefile(use_empty=True)
    h = HumanService.create_human(macro_detail_dict=m, feet_on_ground=False)
    for d, n, v in face: TargetService.load_target(h, os.path.join(LocationService.get_mpfb_data('targets'), d, n + '.target.gz'), weight=v, name=n)
    rig = HumanService.add_builtin_rig(h, 'game_engine')
    p = {'body': h}
    for key, (kind, name) in ASSETS.items():
        d = os.path.join(DATA, kind, name); f = next(x for x in os.listdir(d) if x.endswith('.mhclo'))
        p[key] = HumanService.add_mhclo_asset(os.path.join(d, f), h, asset_type=kind, subdiv_levels=0)
    co = {k: coords(o) for k, o in p.items()}
    heads = {b.name: np.array(b.head_local) for b in rig.data.bones}
    joints = []
    for n in NAMES:
        s = n[-1]
        if n.startswith('fingersA'): q = np.mean([heads[f'{f}_01_{s}'] for f in ('index', 'middle', 'ring', 'pinky')], 0)
        elif n.startswith('fingersB'): q = np.mean([heads[f'{f}_02_{s}'] for f in ('index', 'middle', 'ring', 'pinky')], 0)
        elif n.startswith('thumb'): q = heads[f'thumb_01_{s}']
        else: q = heads[n]
        joints.append(q)
    return p, co, np.array(joints)

print('building the base'); objs, base, J0 = person(macro())
body = objs['body']
keep = group(body, 'body') > 0.5
W = {k: weights(o) for k, o in objs.items()}
polys = [tuple(p.vertices) for p in body.data.polygons if all(keep[v] for v in p.vertices)]

# ---- uniforms, cut from the body itself so they fit every build ----
dom = W['body'].argmax(1)
armw = sum(W['body'][:, NAMES.index(f'{b}_{s}')] for b in ('upperarm', 'lowerarm', 'hand', 'fingersA', 'fingersB', 'thumb') for s in 'lr')
B0 = base['body']; knee = J0[NAMES.index('calf_l')][2]; hip = J0[NAMES.index('thigh_l')][2]; neck = J0[NAMES.index('neck_01')][2]
legs = np.isin(dom, [NAMES.index(f'{b}_{s}') for b in ('thigh', 'calf') for s in 'lr'])
def part(test):
    f = [p for p in polys if all(test[v] for v in p)]
    used = sorted({v for p in f for v in p}); at = {v: i for i, v in enumerate(used)}
    return np.array(used), [tuple(at[v] for v in p) for p in f]
JV, JF = part((B0[:, 2] > hip - 0.09) & (B0[:, 2] < neck + 0.06) & (armw < 0.86) & ~((B0[:, 2] < hip + .02) & legs & (np.abs(B0[:, 0]) < .01)))
SV, SF = part((B0[:, 2] > knee + 0.015) & (B0[:, 2] < hip + 0.17) & (armw < 0.3))
def near(n, faces):
    a = [set() for _ in range(n)]
    for f in faces:
        for i in range(len(f)): a[f[i]].add(f[(i + 1) % len(f)]); a[f[(i + 1) % len(f)]].add(f[i])
    k = max(len(x) for x in a); idx = np.array([list(x) + [i] * (k - len(x)) for i, x in enumerate(a)]); return idx
def edge(n, faces):
    c = {}
    for f in faces:
        for i in range(len(f)): e = tuple(sorted((f[i], f[(i + 1) % len(f)]))); c[e] = c.get(e, 0) + 1
    r = np.zeros(n, bool)
    for (a, b), k in c.items():
        if k == 1: r[a] = r[b] = True
    return r
JN, SN = near(len(JV), JF), near(len(SV), SF); JE, SE = edge(len(JV), JF), edge(len(SV), SF)
def smooth(p, nb, rim, n, k=.5, hold=False):
    p = p.copy()
    for _ in range(n): q = p[nb].mean(1); q[rim, 2] = p[rim, 2]; q[rim] = p[rim] if hold else q[rim]; p += (q - p) * k
    return p
def outside(p, tree, gap):
    """Push anything closer to the skin than the cloth should be back out."""
    out = p.copy()
    for i, v in enumerate(p):
        c, n, _, _ = tree.find_nearest(Vector(v))
        d = (Vector(v) - c).dot(n)
        if d < gap[i]: out[i] = np.array(c + n * gap[i]) if d < 0 else v + np.array(n) * (gap[i] - d)
    return out
def ramp(a, b, x): u = np.clip((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u)

def uniform(co, J):
    b = co['body']; tree = BVHTree.FromPolygons([Vector(v) for v in b], polys)
    hipz, kneez, neckz = J[NAMES.index('thigh_l')][2], J[NAMES.index('calf_l')][2], J[NAMES.index('neck_01')][2]
    # Jersey: hangs off the chest and shoulder blades, loose at the waist.
    p = b[JV]; z = p[:, 2]
    gap = .009 + .03 * ramp(neckz - .1, hipz + .24, z) - .016 * ramp(hipz + .16, hipz + .02, z)
    j = p.copy()
    for _ in range(4): j = outside(smooth(j, JN, JE, 34, hold=True), tree, gap)
    j = smooth(j, JN, JE, 5, hold=True)
    j = outside(j, tree, np.full(len(j), .006))
    # Tucked in: below the waistband it lies flat under the shorts.
    for i in np.where(z < hipz + .165)[0]:
        c, n, _, _ = tree.find_nearest(Vector(j[i])); u = ramp(hipz + .165, hipz + .13, z[i]); j[i] += (np.array(c + n * .004) - j[i]) * u
    # Shorts: a band at the waist, then each leg opens out as it falls.
    p = b[SV]; z = p[:, 2]; s = p.copy()
    gap = .014 + .024 * ramp(hipz + .1, hipz - .1, z)
    for _ in range(5): s = outside(smooth(s, SN, SE, 70), tree, gap)
    fall = ramp(hipz + .02, kneez + .06, z)
    for sd, k in (('l', 1), ('r', -1)):
        hp, kn = J[NAMES.index(f'thigh_{sd}')], J[NAMES.index(f'calf_{sd}')]
        me = p[:, 0] * k > 0
        u = np.clip((hp[2] - s[:, 2]) / (hp[2] - kn[2]), 0, 1)[:, None]; ax = hp + (kn - hp) * u
        r = s - ax; r[:, 2] = 0; L = np.linalg.norm(r, axis=1, keepdims=True) + 1e-6
        want = L + (.05 * fall)[:, None] + np.maximum(0, (.116 * fall)[:, None] - L) * .7
        q = ax + r / L * want; q[:, 2] = s[:, 2]
        q[:, 0] = np.where(q[:, 0] * k < .006, .006 * k, q[:, 0])
        s[me] = s[me] + (q[me] - s[me]) * np.minimum(1, fall[me] * 3)[:, None]
    s = smooth(drape(s, b, hipz), SN, SE, 8)
    return j, s

def hull(q):
    q = sorted(map(tuple, q)); r = []
    for run in (q, q[::-1]):
        h = []
        for p in run:
            while len(h) > 1 and (h[-1][0] - h[-2][0]) * (p[1] - h[-2][1]) - (h[-1][1] - h[-2][1]) * (p[0] - h[-2][0]) <= 0: h.pop()
            h.append(p)
        r += h[:-1]
    return np.array(r)
def drape(s, b, hipz):
    """Cloth bridges hollows and falls straight from the widest point, so the seat of the shorts hangs off the body."""
    levels = np.arange(hipz + .16, hipz - .16, -.01); c = np.array([0, b[(np.abs(b[:, 2] - hipz) < .02) & (np.abs(b[:, 0]) < .2)][:, 1].mean()]); ang = np.linspace(-math.pi, math.pi, 73); R = []
    for L in levels:
        h = hull(b[(np.abs(b[:, 2] - L) < .012) & (np.abs(b[:, 0]) < .3)][:, :2] - c); e = np.roll(h, -1, 0) - h; nrm = np.stack([e[:, 1], -e[:, 0]], 1); nrm /= np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-9; dist = (nrm * h).sum(1)
        d = np.stack([np.cos(ang), np.sin(ang)], 1) @ nrm.T; r = np.where(d > 1e-3, dist / np.maximum(d, 1e-3), 9).min(1); R.append(np.maximum(r, R[-1] - .0015) if R else r)
    R = np.array(R); out = s.copy()
    for i, v in enumerate(s):
        if v[2] < levels[-1]: continue
        q = v[:2] - c; r = np.linalg.norm(q); a = (math.atan2(q[1], q[0]) + math.pi) / math.tau * 72; k = min(71, int(a)); f = min(len(levels) - 1, max(0, (levels[0] - v[2]) / .01)); j = min(len(levels) - 2, int(f))
        want = (R[j, k] * (1 - a + k) + R[j, k + 1] * (a - k)) * (1 - f + j) + (R[j + 1, k] * (1 - a + k) + R[j + 1, k + 1] * (a - k)) * (f - j) + .014
        # Between the legs there is nothing to hang from.
        w = 1 - ramp(hipz - .05, hipz - .15, v[2]) * (1 - ramp(.05, .1, abs(v[0])))
        if want > r: out[i, :2] = c + q / max(r, 1e-6) * (r + (want - r) * w)
    return out

def garment_weights(v, nb, n, drop):
    w = W['body'][v].copy()
    for a, b in drop: w[:, NAMES.index(b)] += w[:, NAMES.index(a)]; w[:, NAMES.index(a)] = 0
    for _ in range(n): w = w * .5 + w[nb].mean(1) * .5
    return w

# ---- twists and locs: short ropes rooted on the scalp ----
scalp = group(body, 'scalp'); head = J0[NAMES.index('head')]
def ropes(count, length, r, hang, jitter):
    bm = body.data; crown = np.array([0, B0[scalp > .5][:, 1].mean(), B0[scalp > .5][:, 2].max() - .1])
    ids = np.where((scalp > .6) & keep)[0]; pick = [ids[rng.integers(len(ids))]]
    d = np.linalg.norm(B0[ids] - B0[pick[0]], axis=1)
    while len(pick) < count: k = int(d.argmax()); pick.append(ids[k]); d = np.minimum(d, np.linalg.norm(B0[ids] - B0[ids[k]], axis=1))
    vs, fs, uv, root = [], [], [], []
    front = B0[ids][:, 1].min()
    for i in pick:
        n = B0[i] - crown; n /= np.linalg.norm(n); a = B0[i] - n * .004; at = a.copy(); dirn = n + rng.normal(0, jitter, 3)
        brow = B0[i][1] < front + .035
        L = length * rng.uniform(.75, 1.1) * (.55 if brow and hang else 1); seg = 7; st = len(vs)
        for k in range(seg + 1):
            u = k / seg; rr = r * (1 - .55 * u ** 3) * (1 + .16 * math.sin(k * 2.4))
            dirn = dirn / np.linalg.norm(dirn); x = np.cross(dirn, [0.3, 1, .2]); x /= np.linalg.norm(x); y = np.cross(dirn, x)
            for q in range(5): t = q / 5 * math.tau + k * .5; vs.append(at + (x * math.cos(t) + y * math.sin(t)) * rr); uv.append((q / 5, u)); root.append(i)
            at = at + dirn * L / seg; dirn = dirn + np.array([0, 0, -hang * 1.1])
            c = B0[scalp > .5].mean(0); o = at - c; o[2] *= .55; dd = np.linalg.norm(o)
            if hang and dd < .105: at = at + o / dd * (.105 - dd)
        for k in range(seg):
            for q in range(5): fs.append((st + k * 5 + q, st + k * 5 + (q + 1) % 5, st + (k + 1) * 5 + (q + 1) % 5, st + (k + 1) * 5 + q))
        fs.append(tuple(st + seg * 5 + q for q in range(5)))
    return np.array(vs), fs, uv, np.array(root)
ROPES = {'hairTwists': ropes(190, .042, .0062, .12, .3), 'hairLocs': ropes(120, .15, .0068, .42, .15)}

# ---- what part of the face is what ----
lips = group(body, 'lips'); L0 = B0[lips > .5]; mouth = L0.mean(0); half = np.abs(L0[:, 0]).max()
isHead = (W['body'][:, NAMES.index('head')] + W['body'][:, NAMES.index('neck_01')]) > .5
x, y, z = np.abs(B0[:, 0]), B0[:, 1], B0[:, 2] - mouth[2]
bump = lambda v, a, b, c, d: ramp(a, b, v) * (1 - ramp(c, d, v))
eyeY = base['eyes'][:, 1].min()
low = bump(z + x * .0, -.075, -.052, .012, .03)  # jaw to upper lip
side = ramp(half + .004, half + .03, x) * bump(z, -.075, -.05, .055, .085) * (1 - ramp(.02, .055, y - J0[NAMES.index('head')][1]))
beard = np.maximum(side * (1 - ramp(.02, .055, z) * (1 - ramp(.05, .068, x))), (1 - ramp(half + .004, half + .02, x)) * bump(z, -.078, -.055, -.02, -.006))
beard = np.maximum(beard, ramp(half - .004, half + .012, x) * (1 - ramp(half + .012, half + .05, x)) * bump(z, -.07, -.045, .008, .02))
stache = bump(z, .004, .011, .02, .028) * (1 - ramp(half - .002, half + .012, x))
goatee = np.maximum(stache, (1 - ramp(half + .002, half + .014, x)) * bump(z, -.072, -.055, -.016, -.008))
front = (y < J0[NAMES.index('head')][1] - .01) & isHead
zone = np.stack([np.clip(scalp, 0, 1), np.where(isHead, np.maximum(beard, stache), 0) * (y < J0[NAMES.index('head')][1] + .045), np.where(front, goatee, 0), np.clip(lips, 0, 1)], 1)
NB = near(len(B0), polys)
for _ in range(2): zone = zone * .5 + zone[NB].mean(1) * .5

# ---- gather every mesh as (positions, faces, uvs per corner, weights) ----
def loops(o, faces_ok=None):
    uv = o.data.uv_layers[0].data; f, u = [], []
    for p in o.data.polygons:
        if faces_ok is None or faces_ok(p): f.append(tuple(p.vertices)); u.append([tuple(uv[i].uv) for i in p.loop_indices])
    return f, u
parts = {}
bf, bu = loops(body, lambda p: all(keep[v] for v in p.vertices)); parts['body'] = (bf, bu, W['body'], None)
for k in ASSETS: f, u = loops(objs[k]); parts[k] = (f, u, W[k], None)
flat = lambda faces: [[(0, 0)] * len(f) for f in faces]
parts['jersey'] = (JF, flat(JF), garment_weights(JV, JN, 5, []), None)
parts['shorts'] = (SF, flat(SF), garment_weights(SV, SN, 9, [('calf_l', 'thigh_l'), ('calf_r', 'thigh_r'), ('spine_01', 'pelvis'), ('spine_02', 'pelvis')]), None)
hw = np.zeros((1, len(NAMES))); hw[0, NAMES.index('head')] = 1
for k, (v, f, uv, root) in ROPES.items(): parts[k] = (f, [[uv[i] for i in q] for q in f], np.repeat(hw, len(v), 0), root)
def everything(co, J):
    j, s = uniform(co, J); c = dict(co); c['jersey'] = j; c['shorts'] = s
    for k, (v, f, uv, root) in ROPES.items(): c[k] = v + (co['body'] - B0)[root]
    return c
base = everything(base, J0)

print('building the variations'); deltas = {}; joints = {}
for name, m, face in [(k, v, ()) for k, v in BODY.items()] + [(k, macro(), v) for k, v in FACE.items()]:
    _, co, J = person(m, face)
    co = everything(co, J); joints[name] = J - J0; deltas[name] = {k: co[k] - base[k] for k in base}

# ---- write it out, y up and facing +z, in meters ----
def turn(a): a = np.asarray(a); return np.stack([a[..., 0], a[..., 2], -a[..., 1]], -1)
blob = bytearray(); head_ = {'bones': NAMES, 'parents': [NAMES.index(p) if p else -1 for _, p in BONES], 'joints': turn(J0).round(5).tolist(), 'jointMoves': {k: turn(v).round(5).tolist() for k, v in joints.items()}, 'parts': {}}
def put(a):
    while len(blob) % 4: blob.append(0)
    o = len(blob); blob.extend(a.tobytes()); return [o, int(a.size)]
for k, (faces, uvs, w, _) in parts.items():
    seen = {}; pos, tri, uvo = [], [], []
    for f, u in zip(faces, uvs):
        ids = []
        for v, t in zip(f, u):
            key = (v, round(t[0], 5), round(t[1], 5))
            if key not in seen: seen[key] = len(pos); pos.append(v); uvo.append(t)
            ids.append(seen[key])
        for i in range(1, len(ids) - 1): tri += [ids[0], ids[i], ids[i + 1]]
    pos = np.array(pos); P = turn(base[k])[pos]
    ww = w[pos]; top = np.argsort(-ww, 1)[:, :4]; tw = np.take_along_axis(ww, top, 1); tw /= np.maximum(tw.sum(1, keepdims=True), 1e-9)
    bw = np.round(tw * 255).astype(int); bw[:, 0] += 255 - bw.sum(1)
    e = {'n': len(pos), 'pos': put(P.astype('<f4')), 'index': put(np.array(tri, '<u2')), 'uv': put(np.array(uvo, '<f4')), 'bone': put(top.astype('u1')), 'weight': put(bw.astype('u1')), 'weld': put(pos.astype('<u2')), 'moves': {}}
    if k == 'body': e['zone'] = put(np.round(np.clip(zone[pos], 0, 1) * 255).astype('u1'))
    for name, d in deltas.items():
        q = turn(d[k])[pos]; hit = np.where(np.abs(q).max(1) > 2e-4)[0] if not (k in ('jersey', 'shorts') and name in FACE) else []
        if len(hit): m = float(np.abs(q).max()); e['moves'][name] = {'scale': m / 32767, 'at': put(hit.astype('<u2')), 'by': put(np.round(q[hit] / m * 32767).astype('<i2'))}
    head_['parts'][k] = e; print(k, e['n'], len(tri) // 3, {a: b['at'][1] for a, b in e['moves'].items()})
lm = {'mouth': turn(mouth).tolist(), 'hip': float(hip), 'knee': float(knee), 'neck': float(neck), 'height': float(B0[keep][:, 2].max())}
head_['marks'] = lm; print(lm, len(blob) / 1e6, 'MB')
os.makedirs(OUT, exist_ok=True)
json.dump({**head_, 'data': base64.b64encode(bytes(blob)).decode()}, open(os.path.join(OUT, 'people.json'), 'w'), separators=(',', ':'))

# ---- textures ----
def image(src, name, size, fmt='JPEG', edit=None):
    i = bpy.data.images.load(src); i.scale(size, size); a = np.empty(size * size * 4, np.float32); i.pixels.foreach_get(a); a = a.reshape(size, size, 4)
    if edit: a = edit(a)
    o = bpy.data.images.new(name, size, size, alpha=True); o.pixels.foreach_set(a.ravel()); o.file_format = fmt
    s = bpy.context.scene.render.image_settings; o.filepath_raw = os.path.join(OUT, name + ('.jpg' if fmt == 'JPEG' else '.png')); o.save(quality=86) if fmt == 'JPEG' else o.save()
def tex(kind, d, end='diffuse.png'): p = os.path.join(DATA, kind, d); return os.path.join(p, next(f for f in sorted(os.listdir(p)) if f.endswith(end) or (end == 'diffuse.png' and 'diffuse' in f and f.endswith('.png'))))
grey = lambda a: np.concatenate([np.repeat((a[..., :3] @ np.array([.3, .59, .11], np.float32))[..., None], 3, 2), a[..., 3:]], 2)
def even(a): g = grey(a); m = g[..., 0][g[..., 3] > .5].mean(); g[..., :3] = np.clip(g[..., :3] / m * .62, 0, 1); return g
image(tex('skins', 'young_african_male'), 'skin-dark', 2048); image(tex('skins', 'young_caucasian_male'), 'skin-light', 2048)
for k, n in (('hairShort', 'short02'), ('hairSwept', 'short04'), ('hairAfro', 'afro01')): image(tex('hair', n), k, 512, 'PNG', even)
image(tex('eyebrows', 'eyebrow006', '.png'), 'brows', 256, 'PNG', even)
image(tex('clothes', 'shoes04'), 'dress', 512); image(tex('clothes', 'male_elegantsuit01'), 'suit', 1024); image(tex('clothes', 'male_casualsuit06'), 'casual', 1024)
eyes = os.path.join(DATA, 'eyes', 'materials'); image(os.path.join(eyes, next(f for f in sorted(os.listdir(eyes)) if f.startswith('brown') and f.endswith('.png'))), 'eyes', 256)
print('done')

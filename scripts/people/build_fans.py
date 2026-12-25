"""
Builds the people in the stands. Run by hand, in the background, when they need to change:

  blender -b --python scripts/people/build_fans.py -- src/court3d/people

Same needs as build_people.py (Blender, the MPFB add-on, MakeHuman's CC0 assets). Each fan is one mesh with three
levels of detail, two bones a corner, and one shared picture for skin, hair and cloth. Colors are put on in the game.
"""
import base64, json, os, sys
import bpy
import numpy as np
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService
from bl_ext.user_default.mpfb.services.locationservice import LocationService

OUT = os.path.abspath(sys.argv[sys.argv.index('--') + 1])
DATA = LocationService.get_user_data()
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

# ---- who sits in the stands ----
def macro(man, age, muscle, weight, height): return dict(gender=1.0 if man else 0.0, age=age, muscle=muscle, weight=weight, proportions=.6, height=height)
FANS = {
    'tee':      dict(m=macro(1, .5, .55, .45, .55), wear='male_casualsuit04', shoes='shoes05', hair='short02', cap=False),
    'crew':     dict(m=macro(1, .55, .5, .72, .5), wear='male_casualsuit02', shoes='shoes05', hair='short04', cap=True),
    'button':   dict(m=macro(1, .78, .45, .66, .5), wear='male_casualsuit03', shoes='shoes04', hair='short04', cap=False),
    'slim':     dict(m=macro(1, .5, .6, .4, .62), wear='male_casualsuit02', shoes='shoes05', hair='short02', cap=False),
    'ponytail': dict(m=macro(0, .5, .5, .45, .5), wear='female_casualsuit01', shoes='shoes05', hair='ponytail01', cap=False),
    'long':     dict(m=macro(0, .6, .45, .6, .45), wear='female_casualsuit01', shoes='shoes05', hair='long01', cap=False),
}
# Triangles for: head and hands, shirt, hair, shoes, jeans.
DETAIL = [(640, 360, 260, 100, 260), (240, 160, 110, 44, 110), (70, 60, 36, 18, 40)]
# Where each picture sits in the shared one: column, row from the bottom, in quarters.
TILES = ['skin_ml', 'skin_md', 'skin_fl', 'skin_fd', 'male_casualsuit04', 'male_casualsuit02', 'male_casualsuit03', 'female_casualsuit01', 'short02', 'short04', 'ponytail01', 'long01', 'short02_a', 'short04_a', 'ponytail01_a', 'long01_a']
spot = lambda n: (TILES.index(n) % 4, TILES.index(n) // 4)

def coords(o):
    n = len(o.data.vertices)
    if not o.data.shape_keys: a = np.empty(n * 3); o.data.vertices.foreach_get('co', a); return a.reshape(-1, 3)
    kb = o.data.shape_keys.key_blocks; base = np.empty(n * 3); kb[0].data.foreach_get('co', base); out = base.copy(); t = np.empty(n * 3)
    for k in kb[1:]:
        if k.value and not k.mute: k.data.foreach_get('co', t); out += (t - base) * k.value
    return out.reshape(-1, 3)
def weights(o):
    w = np.zeros((len(o.data.vertices), len(NAMES))); idx = {g.index: slot(g.name) for g in o.vertex_groups}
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

def plain(name, co, faces, uvs, w):
    """A fresh mesh with only what the game needs, ready to be thinned out."""
    used = sorted({v for f in faces for v in f}); at = {v: i for i, v in enumerate(used)}
    m = bpy.data.meshes.new(name); m.from_pydata([tuple(co[v]) for v in used], [], [tuple(at[v] for v in f) for f in faces]); m.update()
    l = m.uv_layers.new(name='u'); flat = [t for u in uvs for t in u]
    for i, t in enumerate(flat): l.data[i].uv = t
    o = bpy.data.objects.new(name, m); bpy.context.scene.collection.objects.link(o)
    for b, n in enumerate(NAMES): o.vertex_groups.new(name=n)
    for v in used:
        for b in np.nonzero(w[v] > .01)[0]: o.vertex_groups[b].add([at[v]], float(w[v, b]), 'REPLACE')
    return o
def thin(o, tris):
    """How the mesh looks with about this many triangles: positions, uvs, weights and triangles."""
    for m in list(o.modifiers): o.modifiers.remove(m)
    t = o.modifiers.new('t', 'TRIANGULATE'); have = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if tris < have: d = o.modifiers.new('d', 'DECIMATE'); d.ratio = tris / have; d.use_collapse_triangulate = True
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); m = e.to_mesh()
    co = np.array([v.co for v in m.vertices]); nor = np.array([v.normal for v in m.vertices]); w = np.zeros((len(co), len(NAMES)))
    for v in m.vertices:
        for g in v.groups: w[v.index, g.group] = g.weight
    uv = m.uv_layers[0].data; tri = [([m.loops[i].vertex_index for i in p.loop_indices], [tuple(uv[i].uv) for i in p.loop_indices]) for p in m.polygons]
    r = (co, nor, w, tri); e.to_mesh_clear(); return r
def loops(o, ok=lambda p: True):
    uv = o.data.uv_layers[0].data; f, u = [], []
    for p in o.data.polygons:
        if ok(p): f.append(tuple(p.vertices)); u.append([tuple(uv[i].uv) for i in p.loop_indices])
    return f, u

turn = lambda a: np.stack([np.asarray(a)[..., 0], np.asarray(a)[..., 2], -np.asarray(a)[..., 1]], -1)
blob = bytearray(); info = {'bones': NAMES, 'parents': [NAMES.index(p) if p else -1 for _, p in BONES], 'fans': {}}
def put(a):
    while len(blob) % 4: blob.append(0)
    o = len(blob); blob.extend(a.tobytes()); return [o, int(a.size)]

SHIRT, SKIN, HAIR, LEGS, SHOE, EYE, CAP = range(7)
for name, F in FANS.items():
    bpy.ops.wm.read_homefile(use_empty=True)
    d = TargetService.get_default_macro_info_dict(); d.update(F['m']); d['race'] = {'asian': .15, 'caucasian': .5, 'african': .35}
    h = HumanService.create_human(macro_detail_dict=d, feet_on_ground=False); rig = HumanService.add_builtin_rig(h, 'game_engine')
    def wear(kind, n):
        p = os.path.join(DATA, kind, n); return HumanService.add_mhclo_asset(os.path.join(p, next(x for x in os.listdir(p) if x.endswith('.mhclo'))), h, asset_type=kind, subdiv_levels=0)
    eyes, cloth, hair, shoes = wear('eyes', 'low-poly'), wear('clothes', F['wear']), wear('hair', F['hair']), wear('clothes', F['shoes'])
    heads = {b.name: np.array(b.head_local) for b in rig.data.bones}; J = []
    for n in NAMES:
        s = n[-1]
        if n.startswith('fingersA'): q = np.mean([heads[f'{f}_01_{s}'] for f in ('index', 'middle', 'ring', 'pinky')], 0)
        elif n.startswith('fingersB'): q = np.mean([heads[f'{f}_02_{s}'] for f in ('index', 'middle', 'ring', 'pinky')], 0)
        elif n.startswith('thumb'): q = heads[f'thumb_01_{s}']
        else: q = heads[n]
        J.append(q)
    J = np.array(J); jt = lambda n: J[NAMES.index(n)]
    B = coords(h); WB = weights(h); keep = group(h, 'body') > .5; C = coords(cloth); floor = min(B[keep][:, 2].min(), coords(shoes)[:, 2].min())
    # Only the skin that shows: head and neck, and the arms below the sleeve.
    long = F['wear'] in ('male_casualsuit02', 'male_casualsuit03'); reach = np.abs(C[:, 0]).max()
    neck = jt('neck_01')[2] - .03
    arm = np.isin(WB.argmax(1), [NAMES.index(f'{b}_{s}') for b in ('upperarm', 'lowerarm', 'hand', 'fingersA', 'fingersB', 'thumb') for s in 'lr'])
    show = keep & ((B[:, 2] > neck) & ~arm | arm & (np.abs(B[:, 0]) > reach - .05))
    bf, bu = loops(h, lambda p: all(show[v] for v in p.vertices))
    waist = jt('spine_01')[2] + (-.015 if F['m']['gender'] else .0)
    cf, cu = loops(cloth); WC = weights(cloth)

    # The outfit is one mesh of loose pieces. A piece that lies mostly below the waist is the jeans.
    root = list(range(len(C)))
    def find(i):
        while root[i] != i: root[i] = root[root[i]]; i = root[i]
        return i
    for f in cf:
        for v in f[1:]: root[find(v)] = find(f[0])
    piece = np.array([find(i) for i in range(len(C))]); low = {q: C[piece == q][:, 2].mean() < waist for q in set(piece)}; print(name, 'pieces', len(low), 'low', sum(low.values()))
    def worn(shirt): k = [i for i, f in enumerate(cf) if low[piece[f[0]]] != shirt]; return [cf[i] for i in k], [cu[i] for i in k]
    parts = [(SKIN, 'skin_', plain('skin', B, bf, bu, WB), 0), (SHIRT, F['wear'], plain('shirt', C, *worn(True), WC), 1), (LEGS, F['wear'], plain('jeans', C, *worn(False), WC), 4), (SHOE, None, plain('shoes', coords(shoes), *loops(shoes), weights(shoes)), 3)]
    HC = coords(hair)
    if F['cap']:
        # A ball cap: the top of the scalp pushed out, and a bill.
        sc = group(h, 'scalp') > .3; crown = B[sc][:, 2].max(); mid = B[sc].mean(0); band = crown - .085; P = B.copy(); r = P - np.array([0, mid[1], crown - .1]); P = P + r / (np.linalg.norm(r, axis=1, keepdims=True) + 1e-6) * .02
        ok = keep & (B[:, 2] > band) ; f, u = loops(h, lambda p: all(ok[v] for v in p.vertices))
        front = P[ok][:, 1].min(); n0 = len(P); k = 9; a = np.linspace(-1.15, 1.15, k); inner = np.stack([np.sin(a) * .078, front + .078 - np.cos(a) * .078 + .004, np.full(k, band + .004)], 1); outer = np.stack([np.sin(a) * .083, front + .06 - np.cos(a) * .135, band - .012 - .012 * np.cos(a)], 1)
        P = np.concatenate([P, inner, outer]); W2 = np.concatenate([WB, np.zeros((2 * k, len(NAMES)))]); W2[n0:, NAMES.index('head')] = 1
        for i in range(k - 1): q = (n0 + i, n0 + k + i, n0 + k + i + 1, n0 + i + 1); f += [q, q[::-1]]; u += [[(0, 0)] * 4] * 2
        parts.append((CAP, None, plain('cap', P, f, u, W2), 2))
        hf, hu = loops(hair, lambda p: all(HC[v][2] < band + .01 for v in p.vertices))
    else: hf, hu = loops(hair)
    parts.append((HAIR, F['hair'], plain('hair', HC, hf, hu, weights(hair)), 2)); parts.append((EYE, None, plain('eyes', coords(eyes), *loops(eyes), weights(eyes)), -1))
    lips = group(h, 'lips'); mouth = B[lips > .5].mean(0); ey = coords(eyes); eye = ey[ey[:, 0] > 0].mean(0); eye[1] = ey[:, 1].min()
    up = np.array([0, 0, -floor])
    e = {'joints': turn(J + up).round(5).tolist(), 'mouth': turn(mouth + up).round(5).tolist(), 'eye': turn(eye + up).round(5).tolist(), 'tall': round(float(B[keep][:, 2].max() - floor), 4), 'man': bool(F['m']['gender']), 'levels': []}
    for lod, budget in enumerate(DETAIL):
        pos, nor, uv, bone, wt, part, tri = [], [], [], [], [], [], []
        for kind, tile, o, b in parts:
            if b < 0:
                if lod == 2: continue
                n = 44 if lod == 0 else 20
            else: n = budget[b]
            if F['cap'] and b == 2: n = int(n * .6)
            co, nn, w, faces = thin(o, n); seen = {}
            for f, u in faces:
                k = kind
                for v, t in zip(f, u):
                    key = (v, round(t[0], 3), round(t[1], 3), k)
                    if key not in seen:
                        seen[key] = len(pos); pos.append(co[v] + up); nor.append(nn[v]); part.append(k); uv.append((tile, t))
                        q = np.argsort(-w[v])[:2]; s = w[v][q].sum() or 1; bone.append(q); wt.append(w[v][q] / s)
                    tri.append(seen[key])
        # Skin is drawn from the light or the dark picture in the game, so it only says where on the tile it is.
        U = []
        for t, q in uv:
            c, r = spot('skin_ml' if F['m']['gender'] else 'skin_fl') if t == 'skin_' else spot(t) if t else (0, 0)
            U.append(((c + np.clip(q[0], .004, .996)) / 4, (r + np.clip(q[1], .004, .996)) / 4))
        W2 = np.round(np.array(wt) * 255).astype(int); W2[:, 1] = 255 - W2[:, 0]
        e['levels'].append({'n': len(pos), 'pos': put(turn(np.array(pos)).astype('<f4')), 'nor': put(np.round(turn(np.array(nor)) * 127).astype('i1')), 'uv': put(np.array(U).astype('<f4')), 'bone': put(np.array(bone).astype('u1')), 'weight': put(W2.astype('u1')), 'part': put(np.array(part).astype('u1')), 'index': put(np.array(tri).astype('<u2'))})
        print(name, lod, len(pos), 'corners', len(tri) // 3, 'triangles')
    info['fans'][name] = e
json.dump({**info, 'data': base64.b64encode(bytes(blob)).decode()}, open(os.path.join(OUT, 'fans.json'), 'w'), separators=(',', ':')); print(len(blob) / 1e6, 'MB')

# ---- one picture for everything ----
S = 512; sheet = np.zeros((S * 4, S * 4, 4), np.float32); sheet[..., 3] = 1
def load(kind, d, want): p = os.path.join(DATA, kind, d); f = next(x for x in sorted(os.listdir(p)) if want in x and x.endswith('.png')); i = bpy.data.images.load(os.path.join(p, f)); i.scale(S, S); a = np.empty(S * S * 4, np.float32); i.pixels.foreach_get(a); return a.reshape(S, S, 4)
luma = lambda a: a[..., :3] @ np.array([.3, .59, .11], np.float32)
def tile(n, a): c, r = spot(n); sheet[r * S:r * S + S, c * S:c * S + S, :3] = a if a.ndim == 3 else a[..., None]
for n, d in (('skin_ml', 'young_caucasian_male'), ('skin_md', 'young_african_male'), ('skin_fl', 'young_caucasian_female'), ('skin_fd', 'young_african_female')): 
    # Only heads, arms and hands show, so the rest of the tile is one flat tone, which the game also reads to tint by.
    a = load('skins', d, 'diffuse')[..., :3].copy(); a[60:420, :325] = np.median(a[300:400, 100:280].reshape(-1, 3), 0); a[:60, :180] = a[200, 10]; tile(n, a)
for n in ('male_casualsuit04', 'male_casualsuit02', 'male_casualsuit03', 'female_casualsuit01'):
    a = load('clothes', n, 'diffuse'); ao = luma(load('clothes', n, '_ao')); g = luma(a); blue = a[..., 2] - a[..., 0]
    # Denim keeps its fade; shirts keep only their folds, so any color can go on them.
    denim = (blue > .03) & (blue < .32) & (a[..., 2] < .75) if n != 'male_casualsuit03' else (blue > .03)
    row = np.arange(S)[:, None] / S; legs = row < .585 if n != 'male_casualsuit03' else row > .42
    tile(n, np.where(denim & legs, np.clip(g / .42 * .62, 0, 1), .8) * (.45 + .55 * ao))
for n in ('short02', 'short04', 'ponytail01', 'long01'):
    a = load('hair', n, 'diffuse'); g = luma(a); m = a[..., 3] > .5; g = np.clip(g / g[m].mean() * .5, 0, 1); g[~m] = .5; tile(n, g); tile(n + '_a', a[..., 3])
o = bpy.data.images.new('fans', S * 4, S * 4, alpha=False); o.pixels.foreach_set(sheet.ravel()); o.file_format = 'JPEG'; o.filepath_raw = os.path.join(OUT, 'fans.jpg'); o.save(quality=84)
print('done')

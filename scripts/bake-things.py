"""Renders the things the portrait's dots turn into.

    python scripts/bake-things.py [name ...]

Hard shapes are written as distance functions, measured off photographs, and
turned into meshes one material at a time, so panels have real gaps between
them. Blender's path tracer lights and shoots them, and each lands in public/things/<name>.webp with alpha.

The two logos are the companies' own vector files, so they are not here.
Needs bpy, numpy, pillow and scikit-image.
"""
import math
import sys
import tempfile
from pathlib import Path

import bpy
import mathutils
import numpy as np
from PIL import Image
from skimage.measure import marching_cubes

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "things"
SIZE = (496, 620)
SAMPLES = 220

# ── distances ────────────────────────────────────────────────────────────────


def v(*a):
    return np.array(a, dtype=np.float64)


def length(p):
    return np.sqrt((p * p).sum(-1))


def spin(p, axis, deg):
    a = np.radians(deg)
    c, s = np.cos(a), np.sin(a)
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    if axis == "x":
        q = (x, c * y + s * z, -s * y + c * z)
    elif axis == "y":
        q = (c * x - s * z, y, s * x + c * z)
    else:
        q = (c * x + s * y, -s * x + c * y, z)
    return np.stack(q, -1)


def sphere(p, r):
    return length(p) - r


def ellipsoid(p, r):
    r = v(*r)
    k0 = length(p / r)
    k1 = length(p / (r * r))
    return k0 * (k0 - 1) / np.maximum(k1, 1e-6)


def box(p, b, r=0.0):
    q = np.abs(p) - v(*b) + r
    return length(np.maximum(q, 0)) + np.minimum(q.max(-1), 0) - r


def capsule(p, a, b, r, r2=None):
    a, b = v(*a), v(*b)
    pa, ba = p - a, b - a
    h = np.clip((pa * ba).sum(-1) / (ba @ ba), 0, 1)
    return length(pa - ba * h[..., None]) - (r if r2 is None else r + (r2 - r) * h)


def cyl(p, r, h, axis=1, e=0.0):
    others = [i for i in range(3) if i != axis]
    d = np.stack([np.hypot(p[..., others[0]], p[..., others[1]]) - r + e, np.abs(p[..., axis]) - h + e], -1)
    return length(np.maximum(d, 0)) + np.minimum(d.max(-1), 0) - e


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)


def smax(a, b, k=0.012):
    return -smin(-a, -b, k)


def step(x, w):
    t = np.clip(x / w * 0.5 + 0.5, 0, 1)
    return t * t * (3 - 2 * t)


def poly(x, y, pts):
    """Signed distance to a polygon, negative inside."""
    pts = np.asarray(pts, np.float64)
    d = np.full(x.shape, 1e9)
    inside = np.zeros(x.shape, bool)
    for (ax, ay), (bx, by) in zip(pts, np.roll(pts, -1, 0)):
        ex, ey = bx - ax, by - ay
        wx, wy = x - ax, y - ay
        h = np.clip((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1)
        d = np.minimum(d, (wx - ex * h) ** 2 + (wy - ey * h) ** 2)
        inside ^= ((ay > y) != (by > y)) & (x < ex * (y - ay) / (ey if ey else 1e-9) + ax)
    return np.where(inside, -1, 1) * np.sqrt(d)


def curve(ys, vals, soft):
    """A smooth profile through (y, value) pairs."""
    dx = 0.0005
    grid = np.arange(-1.4, 1.4, dx)
    raw = np.interp(grid, ys, vals)
    k = np.exp(-0.5 * np.linspace(-3, 3, int(6 * soft / dx) | 1) ** 2)
    out = np.convolve(np.pad(raw, len(k) // 2, mode="edge"), k / k.sum(), "valid")
    return lambda y: np.interp(y, grid, out)


# ── the things: {material: distance} ─────────────────────────────────────────


def join(parts):
    out = {}
    for name, d in parts:
        out[name] = np.minimum(out[name], d) if name in out else d
    return out


# The Mark III, measured off a front view: y runs from the crown at 1 to the
# chin at -1, x is half the width.
WIDE = curve(
    (-1.4, -1.0, -0.93, -0.82, -0.64, -0.42, -0.19, 0.12, 0.40, 0.62, 0.80, 0.90, 0.96, 0.99, 1.0, 1.4),
    (0.20, 0.215, 0.30, 0.38, 0.49, 0.575, 0.615, 0.635, 0.615, 0.565, 0.475, 0.37, 0.25, 0.14, 0.05, 0.05), 0.012)
FRONT = curve(
    (-1.4, -1.0, -0.90, -0.78, -0.62, -0.40, -0.12, 0.02, 0.10, 0.35, 0.58, 0.78, 0.90, 0.97, 1.0, 1.4),
    (0.66, 0.68, 0.74, 0.755, 0.76, 0.775, 0.765, 0.785, 0.80, 0.765, 0.66, 0.48, 0.30, 0.14, 0.02, 0.02), 0.016)
BACK = curve(
    (-1.4, -1.0, -0.86, -0.70, -0.52, -0.34, -0.10, 0.20, 0.50, 0.74, 0.90, 0.97, 1.0, 1.4),
    (0.26, 0.20, 0.06, -0.14, -0.42, -0.66, -0.80, -0.86, -0.80, -0.62, -0.38, -0.20, -0.08, -0.08), 0.022)
# How far back the gold reaches on the side.
EDGE = curve(
    (-1.4, -0.80, -0.62, -0.40, -0.20, -0.02, 0.05, 0.12, 0.30, 0.55, 0.80, 1.0, 1.4),
    (0.50, 0.44, 0.46, 0.47, 0.34, 0.10, 0.07, 0.13, 0.27, 0.22, 0.10, -0.02, -0.02), 0.012)
# Where the gold cheek gives way to the red jaw.
CHEEK = curve(
    (-1.4, -0.72, -0.64, -0.52, -0.38, -0.24, -0.10, 0.02, 1.4),
    (0.33, 0.33, 0.335, 0.355, 0.41, 0.50, 0.60, 0.80, 0.80), 0.02)


def helmet(p):
    x, y, z = np.abs(p[..., 0]), p[..., 1], p[..., 2]
    a, f, k = WIDE(y), FRONT(y), BACK(y)
    mid, deep = (f + k) / 2, np.maximum((f - k) / 2, 0.02)
    n = 2.35
    q = ((x / a) ** n + (np.abs(z - mid) / deep) ** n) ** (1 / n)
    base = np.maximum((q - 1) * np.minimum(a, deep) * 0.62, np.abs(y) - 1.0)
    behind = 0.12 - z

    notch = poly(x, y, [(-1, 0.415), (0.135, 0.415), (0.205, 0.74), (0.235, 1.3), (-1, 1.3)])
    eye = poly(x, y, [(0.150, -0.052), (0.462, 0.030), (0.440, -0.045), (0.392, -0.076), (0.185, -0.102)])
    brow = y - (-0.030 + 0.115 * np.clip(x / 0.6, 0, 1) ** 1.4)
    mouth = poly(x, y, [(-1, -0.645), (0.205, -0.645), (0.272, -0.735), (0.40, -0.665),
                        (0.40, -0.630), (0.275, -0.698), (0.215, -0.610), (-1, -0.610)])
    chin = poly(x, y, [(-1, -0.775), (0.10, -0.775), (0.115, -0.805), (0.175, -0.805), (0.262, -0.965),
                       (0.262, -1.4), (-1, -1.4)])
    jaw = poly(x, y, [(0.335, -0.655), (0.445, -0.735), (0.30, -0.93), (0.262, -0.965), (0.262, -1.4),
                      (1.4, -1.4), (1.4, -0.655)])
    hollow = poly(x, y, [(0.372, -0.60), (0.425, -0.40), (0.52, -0.235), (0.535, -0.33), (0.485, -0.50), (0.41, -0.625)])
    cheek = np.where(y < 0.02, x - CHEEK(y), -1.0)
    cheek = np.where(y < -0.655, -1.0, cheek)
    # Negative inside the gold.
    plate = np.maximum(np.maximum(EDGE(y) - z, -notch), np.maximum(cheek, np.maximum(-chin, -jaw)))

    gap = 0.0065
    gold = base - 0.030 - 0.022 * step(brow, 0.012)
    gold = smax(gold, plate + gap)
    red = smax(base - 0.004 - 0.014 * step(-chin, 0.02) * (z > 0), gap - plate)
    line = np.maximum(np.abs(brow + 0.010) - 0.0085, behind)
    gold = smax(gold, -line, 0.006)
    for hole in (eye, mouth, hollow):
        cut = np.maximum(hole, behind)
        gold = smax(gold, -cut, 0.010)
        red = smax(red, -cut, 0.010)
    # Panel lines in the red.
    arc = np.maximum(np.abs(np.hypot(y + 0.42, z + 0.66) - 1.02) - 0.005, 0.06 - y)
    low = np.maximum(np.abs(y + 0.50 - 0.35 * (z + 0.1)) - 0.005, z - 0.36)
    crown = np.maximum(np.abs(x - 0.155) - 0.005, np.maximum(0.42 - y, z - 0.42))
    for cut in (np.maximum(arc, 0.2 - x), np.maximum(low, 0.2 - x), crown):
        red = smax(red, -np.maximum(cut, -base - 0.035), 0.006)

    # The disc over the ear, in its ring.
    ey, ez = y + 0.115, z + 0.105
    far = np.hypot(ey, ez)
    red = smax(red, -np.maximum(far - 0.275, 0.48 - x), 0.010)
    ring = smax(np.maximum(far - 0.262, 0.212 - far), np.abs(x - 0.585) - 0.080, 0.014)
    disc = smax(far - 0.203, np.abs(x - 0.550) - 0.080, 0.016)
    disc = smax(disc, -np.maximum(np.abs(ey - 0.45 * ez) - 0.005, np.maximum(-ez, 0.61 - x)), 0.004)
    screws = 9.0
    for sy, sz in ((-0.66, 0.30), (0.50, 0.02)):
        s = cyl(np.stack([x - WIDE(np.array(sy)) + 0.012, y - sy, z - sz], -1), 0.019, 0.022, 0, 0.004)
        screws = np.minimum(screws, s)
    core = base + 0.060
    glow = np.maximum(base + 0.030, np.maximum(eye - 0.006, behind))
    return join([("gold", gold), ("red", red), ("red", ring), ("red", disc), ("steel", screws),
                 ("dark", core), ("glow", glow)])


def quadcopter(p):
    # After a DJI Mavic: a long body, arms that fold, a camera under the nose.
    m = np.stack([np.abs(p[..., 0]), p[..., 1], p[..., 2]], -1)
    x, y, z = m[..., 0], p[..., 1], p[..., 2]
    waist = 0.235 - 0.07 * np.clip(-z, 0, 1) - 0.05 * step(z - 0.45, 0.2)
    body = smax(box(m, (0.235, 0.135, 0.60), 0.09), x - waist, 0.05)
    body = smin(body, ellipsoid(p - v(0, 0.10, -0.06), (0.19, 0.115, 0.53)), 0.05)
    skin = body
    body = smax(body, -np.maximum(np.abs(y - 0.040) - 0.0045, -skin - 0.02), 0.004)
    hatch = np.maximum(np.abs(box(p - v(0, 0.2, -0.16), (0.105, 0.1, 0.27), 0.03)) - 0.0035, -skin - 0.02)
    body = smax(body, -hatch, 0.004)
    for i in range(5):  # the vents at the back
        slot = box(m - v(0.16, 0.075 - 0.028 * i, -0.50), (0.10, 0.0065, 0.05), 0.004)
        body = smax(body, -slot, 0.004)
    parts = [("shell", body)]
    parts.append(("led", box(p - v(0, 0.205, -0.02), (0.040, 0.012, 0.007), 0.005)))
    parts.append(("rubber", cyl(m - v(0.120, 0.060, 0.565), 0.050, 0.045, 2, 0.008)))
    parts.append(("lens", sphere(m - v(0.120, 0.060, 0.590), 0.036)))
    # The camera: a block with one big lens and two small ones.
    cam = p - v(0, -0.125, 0.70)
    parts.append(("rubber", box(cam, (0.165, 0.150, 0.115), 0.045)))
    parts.append(("gloss", box(cam - v(0, 0, 0.09), (0.142, 0.128, 0.034), 0.034)))
    for cx, cy, r in ((0, -0.040, 0.082), (-0.062, 0.083, 0.036), (0.062, 0.083, 0.036)):
        q = cam - v(cx, cy, 0.128)
        rad = np.hypot(q[..., 0], q[..., 1])
        parts.append(("steel", smax(np.maximum(rad - r, r * 0.82 - rad), np.abs(q[..., 2]) - 0.026, 0.006)))
        parts.append(("lens", ellipsoid(q + v(0, 0, 0.006), (r * 0.84, r * 0.84, 0.020))))
    parts.append(("rubber", capsule(p, (0, 0.0, 0.52), (0, -0.05, 0.66), 0.055)))
    turn = {(-1, 1): 62, (1, 1): 8, (-1, -1): 20, (1, -1): 75}
    for sx in (-1, 1):
        for sz in (-1, 1):
            fore = sz > 0
            root = v(0.17 * sx, 0.02 if fore else -0.05, 0.40 if fore else -0.36)
            tip = v(0.86 * sx, 0.07 if fore else 0.0, 0.66 if fore else -0.72)
            elbow = root * 0.62 + tip * 0.38 + v(0, 0.02, 0)
            hinge = cyl(p - root - v(0.015 * sx, 0, 0), 0.085, 0.085, 1, 0.02)
            arm = smin(capsule(p, root, elbow, 0.072, 0.058), capsule(p, elbow, tip, 0.052, 0.046), 0.03)
            parts.append(("shell", smin(arm, hinge, 0.03)))
            foot = -0.36 if fore else -0.17
            end = v(tip[0] + 0.03 * sx, foot, tip[2] + 0.03 * sz)
            parts.append(("shell", capsule(p, tip, end, 0.046, 0.030)))
            parts.append(("rubber", sphere(p - end + v(0, 0.012, 0), 0.030)))
            if fore:
                parts.append(("lamp", box(p - v(tip[0], -0.075, tip[2] + 0.040), (0.012, 0.040, 0.012), 0.008)))
            t = p - tip
            parts.append(("rubber", cyl(t - v(0, 0.040, 0), 0.080, 0.030, 1, 0.01)))
            bell = cyl(t - v(0, 0.108, 0), 0.092, 0.040, 1, 0.012)
            ang = np.arctan2(t[..., 2], t[..., 0])
            slots = np.maximum((np.abs(np.sin(ang * 6)) - 0.55) * 0.05,
                               np.maximum(np.abs(t[..., 1] - 0.108) - 0.018, 0.074 - np.hypot(t[..., 0], t[..., 2])))
            parts.append(("steel", smax(bell, -slots, 0.004)))
            parts.append(("rubber", cyl(t - v(0, 0.165, 0), 0.040, 0.020, 1, 0.008)))
            b = spin(t - v(0, 0.172, 0), "y", turn[(sx, sz)])
            r = np.abs(b[..., 0])
            side = np.sign(b[..., 0])
            chord = 0.030 + 0.062 * np.clip(r / 0.16, 0, 1) - 0.052 * np.clip((r - 0.16) / 0.46, 0, 1) ** 1.6
            lead = b[..., 2] * side + 0.018
            pitch = 0.34 - 0.26 * np.clip(r / 0.62, 0, 1)
            lift = b[..., 1] - pitch * lead - 0.055 * r**2
            blade = np.maximum(np.maximum(r - 0.62, np.abs(lead) - chord), np.abs(lift) - 0.0085) * 0.8
            parts.append(("blade", np.maximum(blade, r - 0.535)))
            parts.append(("orange", np.maximum(blade, 0.535 - r)))
    return join(parts)


def jetcar(p):
    # Thrust SSC: a long nose between two Rolls-Royce Speys, a T for a tail.
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    ax = np.abs(x)
    m = np.stack([ax, y, z], -1)
    along = np.clip((2.55 - z) / 2.2, 0.0, 1)
    r = 0.028 + 0.272 * along**0.80
    nose = np.hypot(x / 0.92, (y + 0.10 + 0.10 * (1 - along)) / 0.95) - r
    nose = np.maximum(np.maximum(nose * 0.72, z - 2.55), -2.1 - z)
    round_ = np.hypot(y + 0.13, z - 1.12)
    badge = np.maximum(round_ - 0.135, 0.08 - ax)
    ring = np.maximum(np.abs(round_ - 0.100) - 0.014, 0.08 - ax)
    parts = [("steel", np.maximum(nose, 2.16 - z))]
    skin = np.maximum(nose, z - 2.16)
    parts.append(("white", np.maximum(np.maximum(nose, badge), -ring)))
    parts.append(("blue", np.maximum(np.maximum(nose, badge), ring)))
    swooshes = 9.0
    for i, name in enumerate(("orange", "white", "yellow")):
        t = z - 0.80 + 1.0 * (y + 0.02)
        s = np.maximum(np.abs(t - 0.060 * i) - 0.024, np.maximum(np.abs(y + 0.10) - 0.13, np.maximum(0.12 - ax, z - 0.97)))
        parts.append((name, np.maximum(nose, s)))
        swooshes = np.minimum(swooshes, s)
    parts.append(("paint", smax(skin, -np.minimum(badge, swooshes), 0.003)))
    parts.append(("steel", capsule(p, (0, -0.20, 2.5), (0, -0.20, 2.98), 0.013)))
    spine = ellipsoid(p - v(0, 0.17, -0.45), (0.21, 0.20, 1.25))
    glass = ellipsoid(p - v(0, 0.215, 0.36), (0.125, 0.115, 0.30))
    parts += [("paint", smax(spine, 0.006 - glass, 0.004)), ("lens", glass)]
    # The engines swell behind the intakes and taper to the jets.
    q = m - v(0.60, 0.03, 0)
    back = np.clip((0.62 - z) / 2.6, 0, 1)
    pod_r = 0.350 + 0.055 * np.sin(np.pi * np.clip(back * 1.6, 0, 1)) - 0.12 * np.clip(back - 0.55, 0, 1) / 0.45
    rad = np.hypot(q[..., 0], q[..., 1])
    outer = np.maximum(np.maximum((rad - pod_r) * 0.8, z - 0.62), -2.0 - z)
    pod = np.maximum(outer, -np.maximum(rad - 0.282, -z))
    pod = np.maximum(pod, -np.maximum(rad - pod_r * 0.80, z + 1.72))
    for at in (0.36, -0.42, -1.10):
        pod = smax(pod, -np.maximum(np.abs(z - at) - 0.005, -outer - 0.012), 0.004)
    sign = np.maximum(np.maximum(np.abs(y - 0.03) - 0.135, np.abs(z + 0.02) - 0.150), 0.70 - ax)
    inner = np.maximum(np.maximum(np.abs(y - 0.03) - 0.110, np.abs(z + 0.02) - 0.125), 0.70 - ax)
    dash = np.maximum(np.maximum(np.abs(y - 0.02 - 0.05 * z) - 0.024, np.abs(z + 0.52) - 0.30), 0.70 - ax)
    parts.append(("paint", smax(pod, -np.minimum(sign, dash), 0.003)))
    parts.append(("white", np.maximum(np.maximum(outer, sign), -inner)))
    parts.append(("green", np.maximum(outer, inner)))
    parts.append(("orange", np.maximum(outer, dash)))
    parts.append(("steel", np.hypot(rad - 0.316, z - 0.62) - 0.044))
    # Fan blades, deep in the intake, round a cone.
    ang = np.arctan2(q[..., 1], q[..., 0])
    saw = np.abs(((ang * 18 / np.pi + 3 * z) % 2) - 1)
    fan = np.maximum(np.maximum((saw - 0.45) * 0.03, rad - 0.280), np.abs(z - 0.10) - 0.05) * 0.6
    parts.append(("steel", fan))
    parts.append(("dark", np.maximum(rad - 0.284, np.abs(z - 0.02) - 0.02)))
    parts.append(("steel", ellipsoid(q - v(0, 0, 0.14), (0.085, 0.085, 0.16))))
    parts.append(("paint", box(m - v(0.30, -0.02, -0.75), (0.30, 0.13, 1.05), 0.08)))
    parts.append(("steel", cyl(m - v(0.52, -0.40, 0.10), 0.15, 0.05, 0, 0.02)))
    t = p - v(0, 0.52, -1.86)
    lean = np.stack([t[..., 0], t[..., 1], t[..., 2] + 0.45 * t[..., 1]], -1)
    parts.append(("paint", box(lean, (0.035, 0.42, 0.22), 0.025) * 0.8))
    parts.append(("paint", box(p - v(0, 0.94, -2.06), (0.52, 0.026, 0.13), 0.02)))
    return join(parts)


# ── from distances to meshes ─────────────────────────────────────────────────


def meshes(fn, lo, hi, h):
    """Marching cubes over only the blocks a surface passes through."""
    lo, hi = v(*lo), v(*hi)
    n = 12
    blocks = np.ceil((hi - lo) / (h * n)).astype(int)
    axes = [lo[i] + (np.arange(blocks[i]) + 0.5) * h * n for i in range(3)]
    centres = np.stack(np.meshgrid(*axes, indexing="ij"), -1).reshape(-1, 3)
    coarse = {}
    for k in range(0, len(centres), 200_000):
        for name, d in fn(centres[k : k + 200_000]).items():
            coarse.setdefault(name, []).append(d)
    coarse = {name: np.concatenate(d).reshape(blocks) for name, d in coarse.items()}
    near = np.zeros(blocks, bool)
    for d in coarse.values():
        near |= np.abs(d) < h * n * 1.3
    todo = np.argwhere(near)
    vols = {}
    for name, d in coarse.items():
        d = np.repeat(np.repeat(np.repeat(d.astype(np.float32), n, 0), n, 1), n, 2)
        vols[name] = np.pad(d, ((0, 1),) * 3, mode="edge")
    off = np.stack(np.meshgrid(*[np.arange(n + 1)] * 3, indexing="ij"), -1).reshape(-1, 3)
    for k in range(0, len(todo), 150):
        idx = (todo[k : k + 150, None, :] * n + off[None]).reshape(-1, 3)
        for name, d in fn(lo + idx * h).items():
            vols[name][idx[:, 0], idx[:, 1], idx[:, 2]] = d
    out = {}
    for name in list(vols):
        vol = vols.pop(name)
        if vol.min() >= 0 or vol.max() <= 0:
            continue
        verts, faces, normals, _ = marching_cubes(vol, 0.0, spacing=(h,) * 3)
        tri = verts[faces]
        out_ = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
        if (tri[:, 0] * out_).sum() < 0:
            faces, out_ = faces[:, ::-1], -out_
        if (normals[faces[:, 0]] * out_).sum() < 0:
            normals = -normals
        out[name] = (verts + lo, faces, normals)
    print("  ", {k: len(f) for k, (_, f, _) in out.items()}, flush=True)
    return out


def add_mesh(name, verts, faces, normals, mat):
    mesh = bpy.data.meshes.new(name)
    mesh.vertices.add(len(verts))
    mesh.vertices.foreach_set("co", np.asarray(verts, np.float32).ravel())
    mesh.loops.add(faces.size)
    mesh.loops.foreach_set("vertex_index", np.ascontiguousarray(faces, np.int32).ravel())
    mesh.polygons.add(len(faces))
    mesh.polygons.foreach_set("loop_start", np.arange(0, faces.size, faces.shape[1], dtype=np.int32))
    mesh.polygons.foreach_set("use_smooth", np.ones(len(faces), bool))
    mesh.update(calc_edges=True)
    if normals is not None:
        mesh.normals_split_custom_set_from_vertices(np.asarray(normals, np.float32).tolist())
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


# ── materials ────────────────────────────────────────────────────────────────

LOOKS = {
    #          colour                  metal rough coat
    "gold": ((0.88, 0.50, 0.115), 1.0, 0.26, 0.15),
    "red": ((0.36, 0.006, 0.006), 0.45, 0.30, 1.0),
    "steel": ((0.62, 0.63, 0.65), 1.0, 0.24, 0.0),
    "dark": ((0.008, 0.008, 0.010), 0.0, 0.6, 0.0),
    "shell": ((0.105, 0.110, 0.120), 0.0, 0.42, 0.15),
    "rubber": ((0.018, 0.018, 0.020), 0.0, 0.55, 0.0),
    "blade": ((0.022, 0.022, 0.024), 0.0, 0.38, 0.2),
    "gloss": ((0.008, 0.008, 0.010), 0.0, 0.06, 1.0),
    "lens": ((0.004, 0.006, 0.014), 0.0, 0.03, 1.0),
    "paint": ((0.006, 0.007, 0.012), 0.0, 0.25, 1.0),
    "orange": ((0.85, 0.16, 0.015), 0.0, 0.35, 0.5),
    "yellow": ((0.85, 0.50, 0.03), 0.0, 0.35, 0.5),
    "white": ((0.80, 0.80, 0.78), 0.0, 0.35, 0.5),
    "blue": ((0.02, 0.09, 0.38), 0.0, 0.35, 0.5),
    "green": ((0.01, 0.20, 0.09), 0.0, 0.35, 0.5),
    "glow": ((1, 1, 1), 0.0, 0.5, 0.0),
    "led": ((1, 1, 1), 0.0, 0.5, 0.0),
    "lamp": ((1, 1, 1), 0.0, 0.5, 0.0),
}


def material(name):
    colour, metal, rough, coat = LOOKS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    b = nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*colour, 1)
    b.inputs["Metallic"].default_value = metal
    b.inputs["Roughness"].default_value = rough
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Coat Roughness"].default_value = 0.04
    coords = nodes.new("ShaderNodeTexCoord")

    def noise(scale, detail=6.0, squash=(1, 1, 1)):
        mapping = nodes.new("ShaderNodeMapping")
        mapping.inputs["Scale"].default_value = squash
        links.new(coords.outputs["Object"], mapping.inputs["Vector"])
        t = nodes.new("ShaderNodeTexNoise")
        t.inputs["Scale"].default_value = scale
        t.inputs["Detail"].default_value = detail
        links.new(mapping.outputs["Vector"], t.inputs["Vector"])
        return t.outputs["Fac"]

    def ramp(source, lo, hi, a, c):
        r = nodes.new("ShaderNodeValToRGB")
        first, last = r.color_ramp.elements[0], r.color_ramp.elements[1]
        first.position, last.position = lo, hi
        first.color, last.color = (*a, 1), (*c, 1)
        links.new(source, r.inputs["Fac"])
        return r.outputs["Color"]

    def bump(source, strength, distance=0.01):
        n = nodes.new("ShaderNodeBump")
        n.inputs["Strength"].default_value = strength
        n.inputs["Distance"].default_value = distance
        links.new(source, n.inputs["Height"])
        links.new(n.outputs["Normal"], b.inputs["Normal"])

    if name in ("gold", "steel"):  # brushed, handled, not quite clean
        b.inputs["Anisotropic"].default_value = 0.5
        links.new(ramp(noise(2.6), 0.30, 0.75, (rough * 0.75,) * 3, (rough * 1.7,) * 3), b.inputs["Roughness"])
        bump(noise(9, 3, (14, 0.8, 14)), 0.10, 0.004)
    elif name in ("red", "paint", "shell"):
        links.new(ramp(noise(3.2), 0.35, 0.8, (rough * 0.85,) * 3, (rough * 1.5,) * 3), b.inputs["Roughness"])
        if name == "shell":
            bump(noise(160, 2), 0.05, 0.002)
    elif name in ("glow", "led", "lamp"):
        tint, power = {
            "glow": ((0.72, 0.93, 1.0), 9), "led": ((0.2, 1.0, 0.35), 6), "lamp": ((1.0, 0.10, 0.03), 7),
        }[name]
        b.inputs["Emission Color"].default_value = (*tint, 1)
        b.inputs["Emission Strength"].default_value = power
    return m


# ── scenes ───────────────────────────────────────────────────────────────────


def empty(name="root"):
    o = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(o)
    return o


def group(objects, turns, at=(0, 0, 0)):
    # `spin` takes the world to the object, and its matrix is the way back.
    basis = np.eye(3)
    for axis, deg in turns:
        basis = spin(basis, axis, deg)
    m = np.eye(4)
    m[:3, :3], m[:3, 3] = basis, at
    root = empty()
    root.matrix_world = mathutils.Matrix(m.tolist())
    for o in objects:
        o.parent = root


def solid(fn, lo, hi, h):
    return [add_mesh(name, *mesh, material(name)) for name, mesh in meshes(fn, lo, hi, h).items()]


def scene_helmet():
    group(solid(helmet, (-0.75, -1.08, -0.98), (0.75, 1.08, 0.92), 0.0060), [("x", 3), ("y", -35)], (0, -0.01, 0))
    return 1.17


def scene_quadcopter():
    group(solid(quadcopter, (-1.55, -0.45, -1.40), (1.55, 0.42, 1.34), 0.0065),
          [("z", -14), ("x", 26), ("y", -33)], (0.02, 0.03, 0))
    return 1.94


def scene_jetcar():
    group(solid(jetcar, (-1.12, -0.62, -2.35), (1.12, 1.02, 3.02), 0.0090),
          [("z", 4), ("x", 24), ("y", -31)], (0.06, 0.03, 0))
    return 2.12


SCENES = {
    "helmet": scene_helmet,
    "quadcopter": scene_quadcopter,
    "jetcar": scene_jetcar,
}

# ── the studio ───────────────────────────────────────────────────────────────


def light(name, at, size, power, colour):
    data = bpy.data.lights.new(name, "AREA")
    data.shape = "RECTANGLE"
    data.size, data.size_y = size
    data.energy, data.color = power, colour
    o = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(o)
    o.location = at
    o.rotation_euler = (-mathutils.Vector(at)).to_track_quat("-Z", "Y").to_euler()


def render(name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    print(name, flush=True)
    view = SCENES[name]()

    # Low sun on the left, like the portrait; a cold strip behind on the right.
    light("key", (-5.2, 3.4, 4.6), (2.6, 3.6), 620, (1.0, 0.86, 0.70))
    light("strip", (4.6, 1.6, -2.6), (0.8, 5.0), 480, (0.72, 0.84, 1.0))
    light("top", (0.5, 6.0, 0.8), (4.0, 2.4), 230, (0.92, 0.96, 1.0))
    light("front", (2.4, 0.2, 7.0), (3.4, 3.4), 90, (1.0, 0.97, 0.93))
    # A real room for the metal to reflect.
    world = scene.world = bpy.data.worlds.new("world")
    world.use_nodes = True
    nodes, links = world.node_tree.nodes, world.node_tree.links
    room = Path(bpy.utils.resource_path("LOCAL")) / "datafiles" / "studiolights" / "world" / "interior.exr"
    env = nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(str(room))
    coords, turn = nodes.new("ShaderNodeTexCoord"), nodes.new("ShaderNodeMapping")
    turn.inputs["Rotation"].default_value = (math.radians(90), 0, math.radians(40))
    links.new(coords.outputs["Generated"], turn.inputs["Vector"])
    links.new(turn.outputs["Vector"], env.inputs["Vector"])
    links.new(env.outputs["Color"], nodes["Background"].inputs["Color"])
    nodes["Background"].inputs["Strength"].default_value = 0.55

    far = 11.0
    cam = bpy.data.cameras.new("cam")
    cam.sensor_fit = "VERTICAL"
    cam.angle = 2 * math.atan(view / far)
    eye = bpy.data.objects.new("cam", cam)
    eye.location = (0, 0, far)
    bpy.context.collection.objects.link(eye)
    scene.camera = eye

    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("METAL", "OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = kind
        except TypeError:
            continue
        prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type == kind
        scene.cycles.device = "GPU"
        break
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 10
    scene.render.film_transparent = True
    scene.render.resolution_x, scene.render.resolution_y = SIZE
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Punchy"
    scene.view_settings.exposure = {"jetcar": 0.6}.get(name, 0.35)
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    with tempfile.TemporaryDirectory() as tmp:
        scene.render.filepath = f"{tmp}/{name}.png"
        bpy.ops.render.render(write_still=True)
        img = Image.open(scene.render.filepath).convert("RGBA")
        OUT.mkdir(parents=True, exist_ok=True)
        img.save(OUT / f"{name}.webp", quality=90, method=6)
    print("  ", (OUT / f"{name}.webp").stat().st_size, "bytes, fills", img.getbbox(), flush=True)


if __name__ == "__main__":
    for name in sys.argv[1:] or SCENES:
        render(name)

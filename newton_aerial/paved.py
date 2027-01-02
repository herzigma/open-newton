"""Teach a small network what driveways, walks, roofs and lawns look like in Newton, and run it over the whole city.

    python -m newton_aerial.paved             # training shapes, training (over an hour on a GPU), then the city
    python -m newton_aerial.paved --run       # only test a trained network and run it over the city

It learns from a study Weston & Sampson made for the City by 2017, which outlined every paved surface on about 4,000 lots: the
apartments, condominiums, shops, schools and churches, but no single-family house. Only the shapes and the kind of surface
are asked for. The same service also holds the owners' names, which are never downloaded. The study is the teacher and not
the source: nothing of it is published here, and its shapes are ten years older than the photographs.

What the network sees of each square foot: red, green, blue and infrared (the 2025 photographs), and from the 2021 laser
survey how bright the ground is, how high the thing above it stands, and how far off the nearest ground return was. Asphalt
is dark to the laser and grass is bright, in the shade too.

Blocks of 2,000 ft, 15 in a hundred, are kept from it and used to test it. The results go to data/newton/paved-test.json.

work/surface.npy   the chance, 0 to 255, that each square foot is [building, paved for vehicles, walk]. The second adds up
                   driveways, lots and streets, since a private road with no street edge on the City's map looks like one.
"""
import argparse
import glob
import json
import time
import urllib.parse
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor

import numpy as np

from newton_aerial import H, ORIGIN, ROOT, W, WORK, X0, Y0, Y1

STUDY = "https://services.arcgis.com/SvSKeSQcFJgqad7l/arcgis/rest/services/Publishing_ImperviousDelivery_FS/FeatureServer/"
CLASSES = ("unknown", "pervious", "building", "driveway or parking", "walk", "other hard ground", "street")
MEAN, STD = np.array([110, 110, 110, 110, 150, 30, 20], "f4"), np.array([50, 45, 45, 50, 45, 50, 25], "f4")
TEST = ROOT / "data/newton/paved-test.json"
SIZE, BATCH, STEPS, BLOCK = 384, 10, 9000, 2000


# ---------- what it sees ----------
def _node(path):
    """One tileset node on a 2 ft grid: sums of brightness and height of its ground returns, and the top of the rest."""
    import laspy
    from pyproj import Transformer
    las = laspy.read(path)
    cls = np.asarray(las.classification)
    k = np.isin(cls, (2, 3, 4, 5, 6))
    if not k.any():
        return None
    r, w, h = 6378137.0, W // 2, H // 2
    lon, lat = np.degrees(np.asarray(las.x)[k] / r), np.degrees(2 * np.arctan(np.exp(np.asarray(las.y)[k] / r)) - np.pi / 2)
    x, y = Transformer.from_crs("EPSG:4269", "EPSG:2249", always_xy=True).transform(lon, lat)
    i, j = ((x - ORIGIN[0] - X0) / 2).astype(int), ((y - ORIGIN[1] - Y0) / 2).astype(int)
    m = (i >= 0) & (i < w) & (j >= 0) & (j < h)
    if not m.any():
        return None
    q, z, t, g = (j[m] * w + i[m]).astype("i8"), np.asarray(las.z)[k][m] * 3.28083333, np.asarray(las.intensity)[k][m] / 257, cls[k][m] == 2
    ground = top = None
    if g.any():
        u, inv = np.unique(q[g], return_inverse=True)
        ground = u, np.bincount(inv, t[g]), np.bincount(inv, z[g]), np.bincount(inv)
    if (~g).any():
        s = np.lexsort((-z[~g], q[~g]))
        a, b = q[~g][s], z[~g][s]
        first = np.r_[True, a[1:] != a[:-1]]
        top = a[first], b[first]
    return ground, top


def laser():
    """work/laser.npy: brightness, height above the ground (thirds of a foot) and distance to a ground return, each 2 ft cell. Row 0 is the south edge.
    work/ground.npy: the height of the ground itself, in feet."""
    from scipy import ndimage as nd
    w, h = W // 2, H // 2
    lit, low, n, high = np.zeros(w * h, "f4"), np.zeros(w * h, "f4"), np.zeros(w * h, "i4"), np.full(w * h, -999, "f4")
    with ProcessPoolExecutor(8) as pool:
        for got in pool.map(_node, sorted(glob.glob(str(ROOT / "sources/newton/lidar/points/*.laz"))), chunksize=16):
            if got and got[0]:
                u, a, b, c = got[0]
                lit[u] += a
                low[u] += b
                n[u] += c
            if got and got[1]:
                high[got[1][0]] = np.maximum(high[got[1][0]], got[1][1])
    n, seen = n.reshape(h, w), n.reshape(h, w) > 0
    far, at = nd.distance_transform_edt(~seen, return_indices=True)
    lit, low = (np.where(seen, v.reshape(h, w) / np.maximum(n, 1), 0)[tuple(at)] for v in (lit, low))
    np.save(WORK / "ground.npy", low.astype("f4"))
    above = np.where(high.reshape(h, w) > -900, high.reshape(h, w) - low, 0)
    np.save(WORK / "laser.npy", np.stack([np.clip(v, 0, 255).astype("u1") for v in (nd.uniform_filter(lit, 2), above * 3, far * 2)]))


class Ground:
    def __init__(self):
        self.photo, self.laser = np.load(WORK / "rgbn.npy", mmap_mode="r"), np.load(WORK / "laser.npy", mmap_mode="r")

    def see(self, r, c, s):
        """The seven bands of a square whose corner is at an even row and column; past the grid's edge, nothing."""
        out = np.zeros((s, s, 7), "u1")
        out[..., 4] = 150
        r0, c0, r1, c1 = max(r, 0), max(c, 0), min(r + s, H), min(c + s, W)
        if r1 > r0 and c1 > c0:
            out[r0 - r:r1 - r, c0 - c:c1 - c, :4] = self.photo[r0:r1, c0:c1]
            for k in range(3):
                v = np.asarray(self.laser[k, (H - r1) // 2:(H - r0) // 2, c0 // 2:c1 // 2])[::-1]
                out[r0 - r:r1 - r, c0 - c:c1 - c, 4 + k] = np.repeat(np.repeat(v, 2, 0), 2, 1)
        return out


# ---------- what it is told ----------
def study(layer, where, fields):
    from newton_aerial.photos import get
    out = []
    while True:
        ask = dict(where=where, outFields=fields, returnGeometry="true", outSR=2249, geometryPrecision=2, resultOffset=len(out), resultRecordCount=1000, orderByFields="OBJECTID", f="json")
        page = json.loads(get(f"{STUDY}{layer}/query?" + urllib.parse.urlencode(ask)))["features"]
        out += page
        if len(page) < 1000:
            return [(f["attributes"], f["geometry"]["rings"]) for f in out if f.get("geometry")]


def kind(a):
    surface, notes = a["Surface"], (a["OtherSurfaceNotes"] or "").strip()
    return 2 if "Roof" in notes else 5 if not surface.startswith("Driveway") else 4 if "walkway" in notes else 3


def labels():
    """work/label.npy: an index into CLASSES for each square foot."""
    import cv2
    from newton_streets.common import read_gz
    out = np.zeros((H, W), "u1")
    corner = np.array([ORIGIN[0] + X0, ORIGIN[1] + Y1])

    def fill(rings, v):
        cv2.fillPoly(out, [np.round((np.asarray(r, float)[:, :2] - corner) * [1, -1] * 16).astype("i4") for r in rings], int(v), shift=4)

    for _, rings in study(0, "ToEvaluateForImpervious=1", "OBJECTID"):
        fill(rings, 1)
    for a, rings in sorted(study(3, "1=1", "OBJECTID,Surface,OtherSurfaceNotes"), key=lambda s: {3: 0, 4: 1, 5: 2, 2: 3}[kind(s[0])]):
        fill(rings, kind(a))
    for _, _, polys in read_gz(ROOT / "data/newton/walk/ground/pavement.json.gz")["cells"]:
        for rings in polys:
            fill([np.reshape(r, (-1, 2)) / 10 + ORIGIN for r in rings], 6)
    np.save(WORK / "label.npy", out)


def held_out(r, c):
    """Whether a square foot is in a block kept for the test. Blocks are numbered from 15,000 ft west of the origin."""
    return (int(r) // BLOCK * 7919 + (int(c) // BLOCK - 1) * 104729) % 100 < 15


# ---------- learning ----------
def network(path=None):
    import segmentation_models_pytorch as smp
    import torch
    net = smp.Unet("resnet34", encoder_weights=None if path else "imagenet", in_channels=7, classes=len(CLASSES))
    if path:
        net.load_state_dict(torch.load(path, map_location="cpu"))
    return net.cuda().to(memory_format=torch.channels_last)


def tensor(squares):
    import torch
    return torch.from_numpy(((np.stack(squares).astype("f4") - MEAN) / STD).transpose(0, 3, 1, 2))


def train(steps=STEPS):
    """Train for so many steps and test the result; with none, test the network there is."""
    import torch
    ground, label = Ground(), np.load(WORK / "label.npy")
    rng, points = np.random.default_rng(1), {}
    for k in (1, 3, 4):
        p = np.argwhere(label[::8, ::8] == k) * 8
        out = np.array([held_out(*q) for q in p])
        points[k], points[-k] = p[~out], p[out]
    test = points[-3][rng.permutation(len(points[-3]))[:320]]

    def batch():
        seen, told = [], []
        while len(seen) < BATCH:
            p = points[rng.choice([1, 3, 3, 3, 4])]
            r, c = (int(v) // 2 * 2 for v in p[rng.integers(len(p))] - SIZE // 2 + rng.integers(-120, 120, 2))
            if r < 0 or c < 0 or r + SIZE > H or c + SIZE > W:
                continue
            y = label[r:r + SIZE, c:c + SIZE].copy()
            for i in range(r // BLOCK, (r + SIZE - 1) // BLOCK + 1):
                for j in range(c // BLOCK, (c + SIZE - 1) // BLOCK + 1):
                    if held_out(i * BLOCK, j * BLOCK):
                        y[max(0, i * BLOCK - r):max(0, (i + 1) * BLOCK - r), max(0, j * BLOCK - c):max(0, (j + 1) * BLOCK - c)] = 0
            a, turn = ground.see(r, c, SIZE), rng.integers(4)
            a, y = np.rot90(a, turn), np.rot90(y, turn)
            if rng.random() < 0.5:
                a, y = a[:, ::-1], y[:, ::-1]
            a = a.astype("f4")
            a[..., :4] = (a[..., :4] * rng.uniform(0.75, 1.3) + rng.uniform(-15, 15)) * rng.uniform(0.93, 1.07, 4)
            seen.append(a)
            told.append(y.astype("i8"))
        return tensor(seen), torch.from_numpy(np.stack(told))

    def score():
        net.eval()
        n = np.zeros((7, 7), "i8")
        with torch.no_grad():
            for k in range(0, len(test), 16):
                at = [(min(max(0, int(r) - SIZE // 2), H - SIZE) // 2 * 2, min(max(0, int(c) - SIZE // 2), W - SIZE) // 2 * 2) for r, c in test[k:k + 16]]
                y = np.stack([np.where(np.vectorize(held_out)(*np.mgrid[r:r + SIZE, c:c + SIZE][:, ::48, ::48]).repeat(48, 0).repeat(48, 1), label[r:r + SIZE, c:c + SIZE], 0) for r, c in at])
                with torch.autocast("cuda"):
                    p = net(tensor([ground.see(r, c, SIZE) for r, c in at]).cuda()).argmax(1).cpu().numpy()
                n += np.bincount(y[y > 0] * 7 + p[y > 0], minlength=49).reshape(7, 7)
        net.train()
        return {CLASSES[k]: dict(overlap=round(float(n[k, k] / (n[k].sum() + n[:, k].sum() - n[k, k])), 3), found=round(float(n[k, k] / n[k].sum()), 3),
                                 right=round(float(n[k, k] / max(1, n[:, k].sum())), 3)) for k in range(1, 7)}

    net = network(None if steps else WORK / "net.pt")
    loss = torch.nn.CrossEntropyLoss(weight=torch.tensor([0, 1, 1, 1.6, 2.2, 1.5, 0.6], device="cuda"), ignore_index=0, label_smoothing=0.03)
    opt = torch.optim.AdamW(net.parameters(), 3e-4, weight_decay=1e-4)
    rate, scale, start = torch.optim.lr_scheduler.OneCycleLR(opt, 6e-4, total_steps=steps or 1, pct_start=0.15), torch.amp.GradScaler("cuda"), time.time()
    with ThreadPoolExecutor(6) as pool:
        queue = [pool.submit(batch) for _ in range(12 if steps else 0)]
        for step in range(1, steps + 1):
            x, y = queue.pop(0).result()
            queue.append(pool.submit(batch))
            with torch.autocast("cuda"):
                e = loss(net(x.cuda(non_blocking=True).to(memory_format=torch.channels_last)), y.cuda(non_blocking=True))
            opt.zero_grad()
            scale.scale(e).backward()
            scale.step(opt)
            scale.update()
            rate.step()
            if step % 500 == 0:
                print(step, round(e.item(), 3), score()[CLASSES[3]], f"{time.time() - start:.0f} s", flush=True)
                torch.save(net.state_dict(), WORK / "net.pt")
        for q in queue:
            q.cancel()
    TEST.write_text(json.dumps(dict(
        what="How the surfaces newton_aerial.paved finds compare with the 2017 study on blocks it was not trained on. overlap: shared area over the area of both. "
             "found: the share of the study's surface it finds. right: the share of what it finds that the study has. The study is eight years older than the photographs.",
        squares=len(test), steps=STEPS, classes=score()), indent=1) + "\n", encoding="utf-8")


def run():
    """Each square seen four ways round, in steps that leave out its edges."""
    import torch
    net, ground = network(WORK / "net.pt").eval(), Ground()
    out = np.lib.format.open_memmap(WORK / "surface.npy", "w+", "u1", (H, W, 3))
    size, edge = 768, 64
    step = size - 2 * edge
    with torch.no_grad(), torch.autocast("cuda"):
        for r in range(-edge, H, step):
            for c in range(-edge, W, step):
                a = ground.see(r, c, size)
                if not a[..., :4].any():
                    continue
                x = tensor([a]).cuda()
                p = sum(torch.flip(net(torch.flip(x, d) if d else x).float().softmax(1), d) if d else net(x).float().softmax(1) for d in ([], [3], [2], [2, 3])) / 4
                p = torch.stack([p[0, 2], p[0, 3] + p[0, 6], p[0, 4]], 2).clamp(0, 1)
                p = (p.cpu().numpy() * 255).astype("u1")[edge:-edge, edge:-edge]
                r1, c1 = min(H, r + edge + step), min(W, c + edge + step)
                out[r + edge:r1, c + edge:c1] = p[:r1 - r - edge, :c1 - c - edge]
    out.flush()


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--run", action="store_true")
    only = ap.parse_args().run
    for name, make in (("laser.npy", laser), ("label.npy", labels)):
        if not only or not (WORK / name).is_file():
            make()
    train(0 if only else STEPS)
    run()


if __name__ == "__main__":
    main()

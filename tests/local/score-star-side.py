"""
score-star-side.py <original.xisf> <corrected.xisf> <run log .jsonl> [--starless <original without stars.xisf>] [--channel k]

How much of the light really in each reflection a correction took off, on the
side that faces the star and on the other three (R94, D472): 1 is all of it,
1.3 means that the reflection is 30 % brighter than what was taken off, so that
an edge is left there. Made because a fit can look right over whole reflections
and leave the brightest edge, the one that faces the star, in the image.

The light taken off is the original less the corrected image, so this judges
what was written, by any version and with any settings. The log (of the same
Apply) tells where the reflections are. Beside the rim the sky is taken for a
smooth surface of the second degree: on structured nebula read the mean and its
error, never one number alone. Images: uncompressed 32-bit XISF. Numbers only
are printed, no names. Needs numpy and scipy.
"""
import argparse, json, re
import numpy as np
from scipy.ndimage import median_filter


def read(path, k):
    b = open(path, 'rb').read()
    n = int.from_bytes(b[8:12], 'little')
    m = re.search(r'<Image [^>]*>', b[16:16 + n].decode('utf8', 'replace')).group(0)
    if 'compression' in m or 'Float32' not in m:
        raise SystemExit('only uncompressed 32-bit images are read: save the image again so')
    w, h, c = [int(v) for v in re.search(r'geometry="(\d+):(\d+):(\d+)"', m).groups()]
    o = int(re.search(r'location="attachment:(\d+):(\d+)"', m).group(1))
    return np.frombuffer(b, dtype='<f4', count=w*h, offset=o + 4*w*h*min(k, c - 1)).reshape(h, w)


def amount(y, l, u, v):
    """The light there in units of l, beside a smooth sky; and its error."""
    A = np.stack([l, np.ones(len(l)), u, v, u*u, u*v, v*v], 1)
    w = np.ones(len(y))
    for _ in range(8):
        q = np.linalg.lstsq(A*w[:, None], y*w, rcond=None)[0]
        e = y - A@q
        s = 1.48*np.median(np.abs(e)) + 1e-12
        w = 1/np.sqrt(1 + (e/(2*s))**2)
    # cells next to each other are not independent: three times the error
    return q[0], 3*s*np.sqrt(np.linalg.inv((A*w[:, None]).T@(A*w[:, None]))[0, 0])


p = argparse.ArgumentParser()
p.add_argument('original'); p.add_argument('corrected'); p.add_argument('log')
p.add_argument('--starless'); p.add_argument('--channel', type=int, default=0)
a = p.parse_args()
before = read(a.original, a.channel)
taken = before.astype(float) - read(a.corrected, a.channel)
sky = read(a.starless, a.channel) if a.starless else before
fits = [r for r in map(json.loads, open(a.log, encoding='utf8')) if r.get('e') == 'fitRecord' and r['frame'][:2] == [before.shape[1], before.shape[0]]]
if not fits:
    raise SystemExit('the log has no Apply for an image of this size')
for g in fits[-1]['patterns']:
    R = g['R']
    b = max(1, round(R/48))
    H, W = before.shape[0]//b, before.shape[1]//b
    cells = lambda x: x[:H*b, :W*b].reshape(H, b, W, b).transpose(0, 2, 1, 3).reshape(H, W, b*b)
    L = cells(taken).mean(2)
    c = np.sort(cells(sky), axis=2)[:, :, b*b//8:max(b*b//8 + 1, 5*b*b//8)].mean(2).astype(float)
    m = median_filter(c, 9)
    s = 1.4826*np.median(np.abs(c - m))
    c = np.where(np.abs(c - m) > 3*s, m, c)
    yy, xx = np.mgrid[0:H, 0:W]
    X, Y = (xx + .5)*b, (yy + .5)*b
    discs = [(q['o'], np.array(q['at'])*R) for q in g['reflections'] if max(abs(int(v)) for v in q['o'].split(',')) == 1]
    # the log keeps the star's place coarsely: what was taken off tells it
    star = np.array(g['star'])*[before.shape[1], before.shape[0]]
    def edge(at):
        v = 0
        for _, d in discs:
            r = np.hypot(X - at[0] - d[0], Y - at[1] - d[1])/R
            i, o = (r > .8) & (r < .95), (r > 1.08) & (r < 1.2)
            if i.sum() > 50 and o.sum() > 50:
                v += L[i].mean() - L[o].mean()
        return v
    for step in (8, 2):
        n = range(-5, 6)
        t = step*max(1, R/384)
        star = max(((edge(star + [i*t, j*t]), i, j) for i in n for j in n))[1:]*np.array([t, t]) + star
    unit = np.abs(L).max()/10
    away = np.hypot(X - star[0], Y - star[1]) > 1.15*R
    print('pattern %s: %d reflections, radius %.0f px' % (g['source'], len(discs), R))
    print('          facing the star     +90 degrees         away from it        +270 degrees')
    sides = [[], [], [], []]
    for o, d in discs:
        dx, dy = (X - star[0] - d[0])/R, (Y - star[1] - d[1])/R
        r = np.hypot(dx, dy)
        t = np.degrees(np.arctan2(dy, dx) - np.arctan2(-d[1], -d[0]))
        row = []
        for k in range(4):
            K = (r > .75) & (r < 1.3) & (np.abs((t - 90*k + 180) % 360 - 180) < 40) & away
            if K.sum() < 350*(R/48/b)**2 or L[K].max() < unit/50:
                row.append('-')
                continue
            v, e = amount(c[K]/unit, L[K]/unit, dx[K], dy[K])
            sides[k].append((v, e))
            row.append('%5.2f +- %.2f' % (v, e))
        print('  %-7s' % o + ' '.join(x.ljust(19) for x in row))
    row = []
    for q in sides:
        q = np.array(q)
        if len(q) < 2:
            row.append('-')
            continue
        w = 1/(q[:, 1]**2 + .04)
        v = (q[:, 0]*w).sum()/w.sum()
        row.append('%5.2f +- %.2f' % (v, np.sqrt(max(1, (w*(q[:, 0] - v)**2).sum()/(len(q) - 1))/w.sum())))
    print('  %-7s' % 'mean' + ' '.join(x.ljust(19) for x in row))

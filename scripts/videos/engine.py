# Start Doing picture-videos: a few painted poses + voices -> a calm animated video, wide (h) and upright (v).
#
#   python engine.py <scene.py> stills 4.5 12 [--v]     look at single frames (tmp/f-<t>.png + tmp/sheet.jpg)
#   python engine.py <scene.py> render [h] [v]          render (both when none is named), + covers
#
# The scene file says WHAT happens (see skills/make-doing-video/SKILL.md); this file knows HOW:
#   - mouths follow the loudness of the voice (closed / small / wide, patched over the pose)
#   - blinks, a soft breathing, a small bounce of whoever talks, a slow camera
#   - captions in the speaker's colour, optional cards, quiet music, loudness -18 LUFS
# Speed: frames are drawn in parallel pieces on every core and the pieces are joined without re-encoding.
import sys, os, json, subprocess, importlib.util, time
from concurrent.futures import ProcessPoolExecutor
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont

SW, SH, FPS, SR = 1536, 864, 30, 48000
VIDEOS = 'C:/workspace/aba/game-assets/videos/'
CAST = VIDEOS + '_cast/'
FONT = 'C:/workspace/BoostMind/zoomcut/fonts/Assistant.ttf'
MUSIC = VIDEOS + 'my-mouth/music/bed-a.mp3'
CREAM = (253, 238, 213)
BOT = 1380                                        # phone layout: where the picture ends and the caption area begins

# The cast: where each child's head, mouth and eyes are in the master picture (poses keep the heads there,
# small shifts are found automatically), and the colour of their captions.
PEOPLE = {
    'ron':  dict(head=(185, 35, 570, 300), mouth=[(447, 330, 56, 34)], eyes=[(380, 251, 39, 38), (494, 232, 32, 42)], colour=(245, 190, 20), filter=(0, .9)),
    'dani': dict(head=(950, 35, 1335, 300), mouth=[(1089, 332, 56, 36)], eyes=[(1037, 239, 34, 40), (1156, 257, 39, 40)], colour=(38, 160, 128), filter=(-3, .9)),
}
NARRATOR = (196, 170, 140)
# filter = (semitones, tempo): ONE per child, in every video.
# A video with other children, or standing children, gives its own PEOPLE (same fields, places measured on its own
# art/master.png) plus, per child, sway=(x0, x1, floor): the strip of picture that breathes with that child, down to
# the floor row. Nothing outside the strips moves (stairs, furniture). Per pose: FACES[pose][who] = dict(head, mouth,
# eyes) for a child who moved to another place, SWAY[pose] = {who: (x0, x1, floor)} for who breathes there.
LEGACY = PEOPLE

yy, xx = np.mgrid[0:SH, 0:SW].astype(np.float32)
def sm(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

# ---------- sound ----------
def load_audio(f, af='anull'):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-af', af, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True)
    x = np.frombuffer(r.stdout, np.float32).copy()
    if not len(x): raise SystemExit(f'no sound from {f} ({af}): {r.stderr.decode()[:300]}')
    return x

def build_voices(S):
    """Places every line on the timeline; returns the mix, the loudness envelopes and when each line is heard."""
    voice, env, span, marks = np.zeros(int(S.DUR * SR), np.float32), {}, {}, {}
    for i, l in S.LINES.items():
        a, b = l['cut']; af = f'atrim={float(a)}:{float(b)},asetpts=PTS-STARTPTS'
        flt = PEOPLE.get(l['who'], {}).get('filter')
        if flt: af += f',rubberband=pitch={2 ** (flt[0] / 12):.4f}:tempo={flt[1]}:formant=shifted:pitchq=quality'
        x = load_audio(f'{S.DIR}voice/{l["file"]}.mp3', af)
        if 'pause_at' in l:                       # a longer pause at the quietest spot near this second of the cut
            c = int(l['pause_at'] / (flt[1] if flt else 1) * SR)
            win = np.array([np.abs(x[k:k + 960]).mean() for k in range(c - 7000, c + 7000, 480)])
            c = c - 7000 + 480 * int(win.argmin()) + 480; gap = l.get('pause', .2)
            x = np.concatenate([x[:c], np.zeros(int(gap * SR), np.float32), x[c:]]); marks[i] = c / SR + gap
        k = np.where(np.abs(x) > .04 * np.abs(x).max())[0]; x = x[max(0, k[0] - 1500):k[-1] + 5000]
        act = np.sqrt(np.convolve(x ** 2, np.ones(2400) / 2400, 'same')); x = x * (.085 / np.sqrt((x[act > .02] ** 2).mean()))
        x[:400] *= np.linspace(0, 1, 400); x[-3000:] *= np.linspace(1, 0, 3000)
        s = int(l['at'] * SR); end = s + len(x)
        if end > len(voice): raise SystemExit(f'line {i} runs past the end of the video')
        for j, (p, q) in span.items():
            if l['at'] < q and p < l['at'] + len(x) / SR - .1: raise SystemExit(f'lines {j} and {i} overlap')
        voice[s:end] += x; span[i] = (l['at'], l['at'] + len(x) / SR - .1)
        e = np.array([np.sqrt((x[int(n * SR / 10):int((n + 1) * SR / 10)] ** 2).mean()) for n in range(int(len(x) / SR * 10))]); env[i] = e / np.percentile(e, 90)
    return voice, env, span, marks

def tok():
    t = np.arange(int(.25 * SR)) / SR
    return (np.sin(2 * np.pi * 420 * t) * np.exp(-t * 38) + .5 * np.sin(2 * np.pi * 870 * t) * np.exp(-t * 60)) * .11

def write_mix(S, voice, out):
    for t in getattr(S, 'TOKS', []):
        s = int(t * SR); k = tok(); voice[s:s + len(k)] += k
    m = load_audio(MUSIC); m = np.tile(m, int(np.ceil(len(voice) / len(m))))[:len(voice)]
    m = m * (.0075 / np.sqrt((m ** 2).mean())); m[:SR] *= np.linspace(0, 1, SR); m[-2 * SR:] *= np.linspace(1, 0, 2 * SR)
    (np.clip(voice + m, -.95, .95) * 32767).astype(np.int16).tofile(out)

# ---------- words ----------
def font(s, w=700):
    f = ImageFont.truetype(FONT, s); f.set_variation_by_axes([w]); return f
heb = lambda s: s[::-1]                           # pure Hebrew only (no digits / Latin): drawn in visual order
def caption(text, col, size=62, maxw=1700):
    f = font(size); words = text.split(); rows = [text]
    if f.getlength(text) > maxw - 90:             # two balanced rows on a phone
        k = min(range(1, len(words)), key=lambda n: max(f.getlength(' '.join(words[:n])), f.getlength(' '.join(words[n:]))))
        rows = [' '.join(words[:k]), ' '.join(words[k:])]
    lh = int(size * 1.2); w = int(max(f.getlength(r) for r in rows)) + int(size * 1.45); h = lh * len(rows) + int(size * .5)
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rounded_rectangle((2, 2, w - 3, h - 3), min(h // 2, int(size * .85)), fill=(255, 253, 247, 245), outline=col, width=6)
    for n, r in enumerate(rows): d.text((w / 2, size * .25 + lh * (n + .5) - 2), heb(r), font=f, fill=(58, 42, 34), anchor='mm')
    return im

def bgra(im):
    a = np.asarray(im).astype(np.float32); return a[..., 2::-1].copy(), a[..., 3:] / 255
def put(canvas, over, cx, cy, alpha):
    if alpha <= 0: return
    c, a = over; h, w = a.shape[:2]; x, y = int(cx - w / 2), int(cy - h / 2)
    x0, y0, x1, y1 = max(0, x), max(0, y), min(canvas.shape[1], x + w), min(canvas.shape[0], y + h)
    r = canvas[y0:y1, x0:x1].astype(np.float32); m = a[y0 - y:y1 - y, x0 - x:x1 - x] * min(1, alpha)
    canvas[y0:y1, x0:x1] = (r * (1 - m) + c[y0 - y:y1 - y, x0 - x:x1 - x] * m).astype(np.uint8)

# ---------- pictures ----------
def soft(cx, cy, rx, ry, f=9):
    m = np.zeros((SH, SW), np.float32); cv2.ellipse(m, (int(cx), int(cy)), (int(rx), int(ry)), 0, 0, 360, 1, -1); return cv2.GaussianBlur(m, (0, 0), f / 2)[..., None]
_off = {}
def offset(src, dst, head):
    """How far this child's head in src sits from the head in dst (px)."""
    k = (id(src), id(dst), head)
    if k not in _off:
        x0, y0, x1, y1 = head; x0, y0 = max(12, x0), max(12, y0); g = lambda i: cv2.cvtColor(i, cv2.COLOR_BGR2GRAY)
        _, _, _, p = cv2.minMaxLoc(cv2.matchTemplate(g(src)[y0 - 12:y1 + 12, x0 - 12:x1 + 12], g(dst)[y0 + 12:y1 - 12, x0 + 12:x1 - 12], cv2.TM_CCOEFF_NORMED))
        _off[k] = (p[0] - 24, p[1] - 24)
    return _off[k]
def squash(im, cx, cy, ry, k):
    """The same mouth, opened less: rows near the mouth line are squeezed, the rim of the patch stays put."""
    d = yy - cy; u = np.abs(d) / ry; return cv2.remap(im, xx, (cy + d * (1 + (1 / k - 1) * (1 - sm(.5, 1, u)))).astype(np.float32), cv2.INTER_LINEAR)
def patch(dst, src, head, areas, master, ref=None, small=None):
    """Copies ellipses (given in master coordinates) from src onto dst, lined up on the child's head."""
    ref = dst if ref is None else ref; master = ref if master is None else master
    dx, dy = offset(src, ref, head); s = cv2.warpAffine(src, np.float32([[1, 0, -dx], [0, 1, -dy]]), (SW, SH), borderMode=cv2.BORDER_REPLICATE)
    ox, oy = offset(master, ref, head); out = dst.astype(np.float32)
    for cx, cy, rx, ry in areas:
        m = soft(cx - ox, cy - oy, rx, ry); out = out * (1 - m) + (squash(s, cx - ox, cy - oy, ry, small) if small else s) * m
    return out.astype(np.uint8)

class Film:
    def __init__(self, scene, layout):
        self.S = S = load_scene(scene); self.v = layout == 'v'
        self.W, self.H = (1080, 1920) if self.v else (1920, 1080)
        self.A = {}; self.master = cv2.imread(f'{S.DIR}art/master.png' if PEOPLE is not LEGACY else CAST + 'master.png')
        self.voice, self.env, self.span, self.marks = build_voices(S)
        if hasattr(S, 'setup'): S.setup(self)
        col = lambda w: PEOPLE[w]['colour'] if w in PEOPLE else NARRATOR
        self.caps = {i: bgra(caption(l['text'], col(l['who']), 84 if self.v else 62, 1040 if self.v else 1700)) for i, l in S.LINES.items()}
        self.cache, self.cards, self.fitted, self.grids = {}, {}, {}, {}
        self.oy, self.ox = np.mgrid[0:self.H, 0:self.W].astype(np.float32)
        self.wall = np.median(self.pic('master')[4:24].reshape(-1, 3), 0)
    def pic(self, name):
        """A pose of this video, or the shared cast pictures (master / talk / oo / unsure / refuse)."""
        if name not in self.A:
            f = f'{self.S.DIR}art/{name}.png'; f = f if os.path.exists(f) else f'{CAST}{name}.png'
            im = cv2.imread(f)
            if im is None: raise SystemExit('missing picture: ' + name)
            self.A[name] = im
        return self.A[name]
    def face(self, pose, who, mouth, blink):
        k = (pose, who, mouth, blink)
        if k not in self.cache:
            base = im = self.pic(pose)
            def put_on(im, name, w, part, small=None):      # a child who moved is measured on this pose, not on the master
                own = getattr(self.S, 'FACES', {}).get(pose, {}).get(w); p = own or PEOPLE[w]
                return patch(im, self.pic(name), p['head'], p[part], None if own else self.master, base, small)
            closed, small, wide = getattr(self.S, 'MOUTHS', {}).get(pose, (None, 'oo', 'talk') if PEOPLE is LEGACY else (None, .65, 'talk'))
            src = (closed, small, wide)[mouth]              # a number = the wide mouth, opened only that much
            if who and src: im = put_on(im, *((wide, who, 'mouth', src) if isinstance(src, float) else (src, who, 'mouth')))
            elif not who and closed and pose in getattr(self.S, 'CLOSED_BY', {}): im = put_on(im, closed, self.S.CLOSED_BY[pose], 'mouth')
            for w in blink or (): im = put_on(im, 'talk', w, 'eyes')
            self.cache[k] = im
        return self.cache[k]
    def at(self, t):
        S = self.S
        pose = [p for a, p in S.POSES if a <= t][-1]
        who, m, talk = None, 0, 0.
        for i, (a, b) in self.span.items():
            w = S.LINES[i]['who']
            if w in PEOPLE and a <= t < b:
                e = self.env[i][min(int((t - a) * 10), len(self.env[i]) - 1)]; who, m = w, (2 if e > .62 else 1 if e > .2 else 0)
                talk = float(np.sin(min(1, (t - a) / .3, (b - t) / .3) * np.pi / 2))
        blink = tuple(w for w in getattr(S, 'BLINKERS', {}).get(pose, tuple(PEOPLE))) if any(b <= t < b + .13 for b in S.BLINKS) else ()
        im = S.special(self, pose, t) if hasattr(S, 'special') else None
        if im is None: im = self.face(pose, who, m, blink)
        # breathing: each child rises a few px from the table / floor up; whoever talks (or chews) bounces softly
        chew = getattr(S, 'CHEW', {}).get(pose, ()); sway = self.sway(pose)
        lift = []
        for n, w in enumerate(w for w, _ in sway):
            v = 2.2 * np.sin(2 * np.pi * t / 3.4 + 1.7 * n)
            if who == w: v += 5 * abs(np.sin(2 * np.pi * t * 1.1)) * talk
            elif w in chew: v += 3.5 * abs(np.sin(2 * np.pi * t * 1.3 + n))
            lift.append(v)
        cam = getattr(S, 'VCAM', S.CAM) if self.v else S.CAM
        for (t0, *c0), (t1, *c1) in zip(cam, cam[1:] + [(1e9, *cam[-1][1:])]):
            if t0 <= t < t1: moving = t1 < 1e8 and c0 != c1; k = float(sm(0, 1, np.float32((t - t0) / (t1 - t0)))) if t1 < 1e8 else 0; cx, cy, z = [p + (q - p) * k for p, q in zip(c0, c1)]
        # The picture hardly changes, so it is fitted to the screen once and kept; each frame only shifts it a few px.
        cam, key = (cx, cy, z, pose in getattr(S, 'MORE_FLOOR', ())), id(im); self.interp = cv2.INTER_LINEAR if moving else cv2.INTER_CUBIC
        still = key in {id(v) for v in self.cache.values()} or key in {id(v) for v in self.A.values()}
        if (key, cam) not in self.fitted:
            c = self.upright(im, cx, z) if self.v else self.wide(im, cx, cy, z, pose)
            if still: self.fitted = {**dict(list(self.fitted.items())[-6:]), (key, cam): c}
        else: c = self.fitted[(key, cam)]
        g = self.grid(cam, sway); move = np.zeros((self.H, self.W), np.float32)
        for a, v in zip(g, lift): cv2.scaleAdd(a, v, move, move)
        canvas = cv2.remap(c, self.ox, cv2.add(self.oy, move), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        for over, alpha in (S.cards(self, t) if hasattr(S, 'cards') else []):
            if self.v: put(canvas, over, 540, 330, alpha)
            else: put(canvas, over, 930, 158, alpha)
        for i, (a, b) in self.span.items():
            nx = min([x for x, _ in self.span.values() if x > a] + [S.DUR]); end = min(b + .7, nx - .25)
            if a - .05 <= t < end: put(canvas, self.caps[i], self.W / 2, 1540 if self.v else 1014, min(1, (t - a + .05) / .15, (end - t) / .15))
        f = min(1, t / .5, (S.DUR - t) / .6)
        if f < 1: canvas = cv2.addWeighted(canvas, f, np.full_like(canvas, CREAM[::-1]), 1 - f, 0)
        return canvas
    def view(self, cx, cy, z):
        s = self.W / SW * z; tx = min(0, max(self.W - SW * s, self.W / 2 - cx * s))
        return s, tx, (BOT - SH * s if self.v else min(0, max(self.H - SH * s, self.H / 2 - cy * s)))
    def sway(self, pose):
        if PEOPLE is LEGACY: return (('ron', None), ('dani', None))          # left half / right half of the table
        own = getattr(self.S, 'SWAY', {}).get(pose); return tuple(own.items() if own is not None else ((w, p['sway']) for w, p in PEOPLE.items() if 'sway' in p))
    def grid(self, cam, sway):
        """How much each screen pixel moves when each child rises by one picture px."""
        if (cam, sway) not in self.grids:
            s, tx, ty = self.view(*cam[:3]); k = SW / (SW + 120) if cam[3] and not self.v else 1
            px, py = ((self.ox - tx) / s - (SW / 2) * (1 - k)) / k, (self.oy - ty) / s / k; g = []
            for n, (w, strip) in enumerate(sway):
                up = np.clip(1 - py / (strip[2] if strip else getattr(self.S, 'STILL_BELOW', SH)), 0, 1) * s * k
                if self.v: up = np.where(py < 0, up * np.clip(1 + py / 60, 0, 1), up)
                if strip: up = up * sm(strip[0] - 25, strip[0], px) * (1 - sm(strip[1], strip[1] + 25, px))
                else: half = sm(690, 850, px); up = up * (half if n else 1 - half)
                g.append(up.astype(np.float32))
            self.grids = {**dict(list(self.grids.items())[-3:]), (cam, sway): g}
        return self.grids[(cam, sway)]
    def wide(self, im, cx, cy, z, pose):
        W, H = self.W, self.H
        if pose in getattr(self.S, 'MORE_FLOOR', ()):    # a little smaller with more floor below, so the caption covers nobody
            im = cv2.copyMakeBorder(im, 0, 0, 60, 60, cv2.BORDER_REPLICATE); b = (im if PEOPLE is LEGACY else cv2.copyMakeBorder(self.pic(getattr(self.S, 'FLOOR', 'master')), 0, 0, 60, 60, cv2.BORDER_REPLICATE))[-24:]; im = np.vstack([im, b[::-1], b, b[::-1]])
            im = cv2.resize(im, (SW, round(im.shape[0] * SW / im.shape[1])), interpolation=cv2.INTER_AREA)[:SH]
        s, tx, ty = self.view(cx, cy, z)
        return cv2.warpAffine(im, np.float32([[s, 0, tx], [0, s, ty]]), (W, H), flags=self.interp)
    def upright(self, im, cx, z):
        """Phone: the picture is a band across the screen, the wall goes on above it, the caption sits below it."""
        W = self.W; s, tx, ty = self.view(cx, 0, z)
        out = cv2.warpAffine(im, np.float32([[s, 0, tx], [0, s, ty]]), (W, self.H), flags=self.interp, borderMode=cv2.BORDER_CONSTANT, borderValue=tuple(float(c) for c in self.wall))
        y = int(max(0, np.ceil(ty))); n = getattr(self.S, 'MELT', 40)      # melt the picture's top edge into the plain wall colour
        if y: out[:y] = self.wall
        a = np.linspace(0, 1, n)[:, None, None]; out[y:y + n] = (out[y:y + n] * a + self.wall * (1 - a)).astype(np.uint8)
        out[BOT:] = CREAM[::-1]
        return out

def load_scene(path):
    spec = importlib.util.spec_from_file_location('scene', path); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    global PEOPLE; PEOPLE = getattr(m, 'PEOPLE', LEGACY)
    m.DIR = os.path.dirname(os.path.abspath(path)).replace('\\', '/') + '/'; os.makedirs(m.DIR + 'tmp', exist_ok=True); return m

# ---------- rendering ----------
def piece(job):
    scene, layout, a, b, out = job
    cv2.setNumThreads(1); F = Film(scene, layout)
    p = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{F.W}x{F.H}', '-r', str(FPS), '-i', '-',
                          '-c:v', 'libx264', '-threads', '1', '-crf', '18', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-f', 'mpegts', out], stdin=subprocess.PIPE)
    for n in range(a, b): p.stdin.write(F.at(n / FPS).tobytes())
    p.stdin.close()
    if p.wait(): raise RuntimeError('ffmpeg failed on ' + out)
    return out

def render(scene, layouts):
    S = load_scene(scene); t0 = time.time(); n = int(S.DUR * FPS); tag = S.NAME + '-' + str(os.getpid())
    mix = f'{S.DIR}tmp/mix-{tag}.raw'; write_mix(S, build_voices(S)[0], mix)
    workers = max(2, (os.cpu_count() or 4) - 2); per = workers // len(layouts); jobs = []
    for l in layouts:
        e = np.linspace(0, n, per + 1).astype(int); jobs += [(scene, l, int(a), int(b), f'{S.DIR}tmp/{tag}-{l}-{k:02d}.ts') for k, (a, b) in enumerate(zip(e, e[1:]))]
    with ProcessPoolExecutor(workers) as ex: list(ex.map(piece, jobs))
    for l in layouts:
        parts = [j[4] for j in jobs if j[1] == l]; out = f'{S.DIR}{S.NAME}{"-v" if l == "v" else ""}.mp4'
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', 'concat:' + '|'.join(parts), '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', mix, '-map', '0:v', '-map', '1:a',
                        '-c:v', 'copy', '-af', 'loudnorm=I=-18:TP=-2:LRA=11', '-ar', '48000', '-c:a', 'aac', '-b:a', '160k', '-t', str(n / FPS), '-movflags', '+faststart', out], check=True)
        cv2.imwrite(out[:-4] + '.jpg', cover(scene, l), [cv2.IMWRITE_JPEG_QUALITY, 84])
        for p in parts: os.remove(p)
        print(out, f'{os.path.getsize(out) / 1e6:.1f} MB')
    os.remove(mix); print(f'{S.DUR}s x {len(layouts)} in {time.time() - t0:.1f}s')

def cover(scene, l):
    F = Film(scene, l); F.caps = {i: (c[0], c[1] * 0) for i, c in F.caps.items()}
    im = F.at(F.S.COVER); return cv2.resize(im, (540, 960) if l == 'v' else (960, 540), interpolation=cv2.INTER_AREA)

if __name__ == '__main__':
    scene, cmd, *a = sys.argv[1:]
    if cmd == 'render': render(scene, [x for x in a if x in 'hv'] or ['h', 'v'])
    else:
        l = 'v' if '--v' in a else 'h'; ts = [x for x in a if x != '--v']; F = Film(scene, l); ims = []
        for t in ts: im = F.at(float(t)); cv2.imwrite(f'{F.S.DIR}tmp/f-{t}.png', im); ims.append(cv2.resize(im, (270, 480) if l == 'v' else (640, 360), interpolation=cv2.INTER_AREA))
        c = 6 if l == 'v' else 3; ims += [np.full_like(ims[0], 255)] * (-len(ims) % c)
        cv2.imwrite(F.S.DIR + 'tmp/sheet.jpg', np.vstack([np.hstack(ims[k:k + c]) for k in range(0, len(ims), c)])); print({i: tuple(round(float(x), 2) for x in s) for i, s in F.span.items()})

"""Builds background-cutout.mp4 and shots.js from a 24 fps, 16:9 video.

The output video holds the picture (1920x1080) with a black-and-white cutout of the people below it (1920x540).
shots.js lists every shot: whether the name can stand behind the people without being hidden, and where the
people are, so phones can follow them.

  python tools/make-cutout.py SOURCE START SECONDS WORKDIR MODEL [EXTRA] [--shots-only]

MODEL is rvm_resnet50_fp32.torchscript from github.com/PeterL1n/RobustVideoMatting (release v1.0.0).
EXTRA is an optional folder of masks named by frame, 0000.png on, added to the cutout: things that aren't people. track-objects.py makes them.
The shot list is saved as WORKDIR/shots.json. Cuts hidden in a blurry whip-pan can be missed: add them there, delete
WORKDIR/people.npy, and run it again.
--shots-only rewrites shots.js without encoding the video again.
Needs ffmpeg, numpy, pillow, and torch with a CUDA graphics card.
"""
import json, os, subprocess, sys, time
import numpy as np
from PIL import Image

source, start, seconds, work, model = [a for a in sys.argv[1:] if a != '--shots-only'][:5]
extra = next(iter([a for a in sys.argv[1:] if a != '--shots-only'][5:]), None)
site = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W, H, EVERY = 1280, 720, 6
clip = ['-ss', start, '-t', seconds, '-i', source]
began = time.time()
say = lambda *a: print(f'{time.time() - began:4.0f}s', *a, flush=True)


def frames(w, h):
    p = subprocess.Popen(['ffmpeg', '-v', 'error', *clip, '-vf', f'scale={w}:{h}:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE, bufsize=w * h * 12)
    while len(b := p.stdout.read(w * h * 3)) == w * h * 3:
        yield np.frombuffer(b, np.uint8).reshape(h, w, 3)


def find_shots():
    small = np.stack(list(frames(96, 54))).astype(np.float32) / 255
    d = np.r_[0, np.abs(np.diff(small, axis=0)).mean((1, 2, 3))]
    around = [np.median(np.r_[d[max(1, i - 6):i], d[i + 1:i + 7]]) if i else 0 for i in range(len(d))]
    cuts = [i for i in range(1, len(d)) if d[i] > .055 and d[i] > around[i] * 2.6 and d[i] == d[max(0, i - 3):i + 4].max()]
    return len(d), list(zip([0] + cuts, cuts + [len(d)]))


def cut_people(n, shots, path):
    import torch
    net = torch.jit.freeze(torch.jit.load(model, map_location='cuda').eval())
    out = np.lib.format.open_memmap(path + '.part', 'w+', np.uint8, (n, H, W))
    feed = frames(W, H)
    load = lambda: torch.from_numpy(next(feed).copy()).cuda().permute(2, 0, 1).float()[None] / 255
    with torch.inference_mode():
        for a, b in shots:
            head, memory = [load() for _ in range(min(10, b - a))], [None] * 4
            for x in head[::-1]:                      # run into each shot backwards first, so its opening frames are clean too
                _, _, *memory = net(x, *memory, downsample_ratio=.4)
            for k, i in enumerate(range(a, b)):
                _, alpha, *memory = net(head[k] if k < len(head) else load(), *memory, downsample_ratio=.4)
                out[i] = (alpha[0, 0].clamp(0, 1) * 255).byte().cpu().numpy()
    out.flush(); del out
    os.replace(path + '.part', path)               # only a finished file gets the real name, so a stopped run starts over


def follow(mass, a, b, view):
    """The steadiest path that keeps as much of the people as possible inside a phone-shaped window."""
    steps, spots = np.arange(-(-a // EVERY), max(-(-a // EVERY), (b - 1) // EVERY) + 1), np.linspace(view / 2, 1 - view / 2, 48)
    cols = mass.shape[1]; run = np.cumsum(np.pad(mass, ((0, 0), (1, 0))), 1)
    inside = lambda i: np.array([run[i, int((s + view / 2) * cols)] - run[i, int((s - view / 2) * cols)] for s in spots])
    gain = np.stack([inside(min(i * EVERY, len(mass) - 1)) for i in steps]); gain = gain / (gain.max() + 1e-6) - .15 * np.abs(spots - .5)
    pay = .45 * np.abs(spots[:, None] - spots[None]) / view
    best, back = gain[0], []
    for g in gain[1:]:
        t = best[None] - pay; back.append(t.argmax(1)); best = g + t.max(1)
    path = [int(best.argmax())]
    for k in back[::-1]: path.append(int(k[path[-1]]))
    x = spots[path[::-1]]; k = np.hanning(5); k /= k.sum()
    return steps, np.convolve(np.pad(x, 2, mode='edge'), k, 'valid')


os.makedirs(work, exist_ok=True)
list_file, people_file = f'{work}/shots.json', f'{work}/people.npy'
if not os.path.exists(list_file):
    n, shots = find_shots(); json.dump({'n': n, 'shots': shots}, open(list_file, 'w'))
found = json.load(open(list_file)); n, shots = found['n'], found['shots']
say(n, 'frames,', len(shots), 'shots')
if not os.path.exists(people_file): cut_people(n, shots, people_file)
people = np.load(people_file, mmap_mode='r')
say('people cut out')

# Join the cutouts, write them as a lossless video, and keep small copies to measure.
small, crowd = np.zeros((2, n, 90, 160), np.float32)
pipe = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', f'{W}x{H}', '-r', '24', '-i', '-', '-vf', 'scale=1920:540:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '0', f'{work}/cutout.mkv'], stdin=subprocess.PIPE)
for i in range(n):
    m = np.clip((people[i].astype(np.float32) / 255 - .08) / .84, 0, 1)
    crowd[i] = m.reshape(90, 8, 160, 8).mean((1, 3))
    name = f'{extra}/{i:04d}.png'
    if extra and os.path.exists(name): m = np.maximum(m, np.asarray(Image.open(name), np.float32) / 255)
    m = (m * 255).astype(np.uint8); pipe.stdin.write(m.tobytes()); small[i] = m.reshape(90, 8, 160, 8).mean((1, 3)) / 255
pipe.stdin.close(); assert pipe.wait() == 0
say('cutouts joined')

# Where the name sits on screen, as (top, bottom) shares of the height: normal and cinema, on wide and tall screens.
TALL = 375 / 812 / (16 / 9) / 1.06
SEEN = slice(8, 50)      # the rows a phone shows clearly, above the player: heads and chests, not legs
NAME = [('wide', .49, .74), ('wide', .77, .96), ('tall', .35, .50), ('tall', .80, .97)]
interest = crowd + .2 * np.clip(small - crowd, 0, 1)          # phones follow people first, then anything else
focus, rows = np.full(-(-n // EVERY), 50), []


def hidden(a, b, band, mid, wide, full=.55):
    """How many of the seven letters people cover during a shot, leaving out its busiest moments."""
    y0, y1 = [int(((v - .5) / 1.06 + .5) * 90) for v in band]; counts = []
    for i in range(a, b, 3):
        edge = np.clip((mid(i) - wide / 2 + wide * np.linspace(.03, .97, 8)) * 160, 0, 159.9)
        counts.append(sum(small[i, y0:y1, int(p):max(int(p) + 1, int(np.ceil(q)))].mean() > full for p, q in zip(edge, edge[1:])))
    return np.percentile(counts, 70)


for a, b in shots:
    steps, path = follow(interest[:, SEEN].sum(1), a, b, TALL)
    at = lambda x: lambda i: x[min(len(x) - 1, max(0, i // EVERY - steps[0]))]
    # On a phone, someone in the middle covers most of the name: try them to one side, as long as they stay in the picture.
    inside = lambda x: np.mean([interest[i, SEEN, int(max(0, at(x)(i) - TALL / 2) * 160):int((at(x)(i) + TALL / 2) * 160)].sum() for i in range(a, b, 3)])
    keep, options = inside(path), []
    for aside in (0, -.12, .12, -.18, .18):
        x = np.clip(path + aside * TALL, TALL / 2, 1 - TALL / 2)
        if aside == 0 or inside(x) > .9 * keep: options.append((hidden(a, b, NAME[2][1:], at(x), TALL, .45) + .5 * hidden(a, b, NAME[3][1:], at(x), TALL, .45) + abs(aside) * 2, len(options), x))
    path = min(options, key=lambda o: o[:2])[2]
    ok = steps < len(focus); focus[steps[ok]] = np.round(path[ok] * 100)
    flags = 0
    for bit, (shape, *band) in enumerate(NAME):
        count = hidden(a, b, band, lambda i: .5, .85) if shape == 'wide' else hidden(a, b, band, at(path), TALL, .45)
        flags |= int(count <= (3 if shape == 'wide' else 4)) << bit
    rows.append([a, flags]); best = np.mean([np.convolve(interest[i, SEEN].sum(0), np.ones(int(TALL * 160)), 'valid').max() for i in range(a, b, 3)])
    if best > 20 and inside(path) < .75 * best: print(f'  shot at {a / 24:.1f}s: phones see {inside(path) / best:.0%} of the people they could')
with open(f'{site}/shots.js', 'w', encoding='utf8', newline='\n') as f:
    f.write('/* Written by tools/make-cutout.py. shots: first frame, then bits for whether the name stands behind the people\n   (1 normal, 2 cinema, 4 normal on a phone, 8 cinema on a phone). focus: where to look, in % of the width, every few frames. */\n')
    f.write(f'window.SHOTS = {{ every: {EVERY},\n  shots: {json.dumps(rows, separators=(",", ":"))},\n  focus: {json.dumps(focus.tolist(), separators=(",", ":"))} }};\n')
say('shots.js written;', ', '.join(f'{label} {sum((b - a) for (a, b), r in zip(shots, rows) if r[1] >> k & 1) / n:.0%}' for k, label in enumerate(['normal', 'cinema', 'phone', 'phone cinema'])), 'of the video has the name behind')

if '--shots-only' in sys.argv: sys.exit()
# Both halves say which colours they use. Otherwise ffmpeg converts the picture on the way and it comes out 3% darker.
BT709 = 'setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709'
common = ['-filter_complex', f'[0:v]scale=1920:1080,setsar=1,fps=24,setpts=PTS-STARTPTS,format=yuv420p,{BT709}[a];[1:v]fps=24,setsar=1,setpts=PTS-STARTPTS,{BT709}[b];[a][b]vstack=shortest=1,settb=1/24,setpts=N,{BT709}[v]', '-r', '24', '-map', '[v]', '-an', '-frames:v', str(n), '-c:v', 'libx264', '-preset', 'slow', '-b:v', '2400k', '-maxrate', '5500k', '-bufsize', '11000k', '-g', '96', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-passlogfile', f'{work}/pass']
for k in (1, 2):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *clip, '-i', f'{work}/cutout.mkv', *common, '-pass', str(k), *(['-f', 'null', '-'] if k == 1 else ['-movflags', '+faststart', f'{site}/background-cutout.mp4'])], check=True)
    say('encode pass', k)
say(f"{os.path.getsize(f'{site}/background-cutout.mp4') / 1e6:.1f} MB")

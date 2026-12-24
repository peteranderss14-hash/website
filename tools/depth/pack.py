"""raw.npy (from depth.py) -> depth.webp: small pictures of how near everything is, white is near. One for the first and last frame of every shot and every
6th frame between. The upper half of the sheet shows the room as if nobody stood in it, the lower half the people. python pack.py RAW.npy OUT.webp"""
import re, subprocess, sys, numpy as np, cv2
from scipy.ndimage import gaussian_filter1d
here = __file__.replace('\\', '/').rsplit('/tools/', 1)[0]; raw = np.load(sys.argv[1]).astype(np.float32); n = len(raw); W, H = 96, 54
src = open(here + '/shots.js', encoding='utf8').read(); shots = [int(a) for a, _ in re.findall(r'\[(\d+),(\d+)\]', src[src.index('shots:'):src.index(']]') + 2])]; ends = shots[1:] + [n]
b = subprocess.run(['ffmpeg', '-v', 'error', '-i', here + '/background-cutout.mp4', '-vf', 'crop=1920:540:0:1080,scale=192:108:flags=area', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], capture_output=True).stdout; who = np.frombuffer(b, np.uint8).reshape(-1, 108, 192).astype(np.float32) / 255
def fill(v, w):
    """Everything where w is 0 is borrowed from around it, from ever further away."""
    out, got = v * w, w.copy()
    for s in (3, 6, 12, 24, 48, 96): a, c = cv2.GaussianBlur(v * w, (0, 0), s), cv2.GaussianBlur(w, (0, 0), s); k = np.clip(1 - got, 0, 1) * np.clip(c * 30, 0, 1); out += a / np.maximum(c, 1e-5) * k; got += k
    return out / np.maximum(got, 1e-5)
cells = []
for a, z in zip(shots, ends):
    d = raw[a:z].copy(); m = who[a:z]; bare = m < .1
    # the tool judges every frame anew; frames of one shot are brought to one scale so nothing flickers
    mid = np.array([np.median(x[y]) if y.sum() > 800 else np.median(x) for x, y in zip(d, bare)]); far = np.array([np.percentile(x, 3) for x in d]); near = np.array([np.percentile(x, 98) for x in d]); s = min(6, len(d) / 4)
    soft = lambda v: gaussian_filter1d(v, s, mode='nearest') if len(v) > 3 else v
    d = (d - far[:, None, None]) / (near - far)[:, None, None]; lo, hi = np.percentile(d, 2), np.percentile(d, 99); d = np.clip((d - lo) / (hi - lo + 1e-6), 0, 1); d = gaussian_filter1d(d, min(2.5, len(d) / 6), axis=0, mode='nearest') if len(d) > 5 else d
    for f in list(range(a, z - 1, 6)) + [z - 1]:
        x, w = d[f - a], who[f]; grown = cv2.GaussianBlur(cv2.dilate(w, np.ones((9, 9))), (0, 0), 1.5); room = cv2.GaussianBlur(fill(x, np.clip(1 - grown * 1.3, 0, 1)), (0, 0), 1.6); core = np.clip(cv2.erode(w, np.ones((3, 3))) * 1.2 - .2, 0, 1)
        people = cv2.GaussianBlur(fill(x, core), (0, 0), 3) if core.sum() > 30 else room; people = np.maximum(people, room + .04); cells.append((cv2.resize(room, (W, H), interpolation=cv2.INTER_AREA), cv2.resize(np.clip(people, 0, 1), (W, H), interpolation=cv2.INTER_AREA)))
rows = -(-len(cells) // 32); sheet = np.zeros((rows * 2 * H, 32 * W), np.uint8)
for i, c in enumerate(cells):
    for k in (0, 1): y, x = (i // 32 + k * rows) * H, i % 32 * W; sheet[y:y + H, x:x + W] = np.clip(c[k] * 255, 0, 255)
from PIL import Image
Image.fromarray(sheet).save(sys.argv[2], quality=82, method=6); Image.fromarray(sheet[:H * 6]).save('../depth/look.jpg'); Image.fromarray(sheet[rows * H:(rows + 6) * H]).save('../depth/look2.jpg'); import os; print(len(cells), 'pictures', sheet.shape, os.path.getsize(sys.argv[2]), 'bytes')

"""Adds the things marked in objects.txt to the cutout: whatever stands in front of the name, and people the first pass missed.

  python tools/track-objects.py SOURCE START SECONDS WORKDIR SAM2 [--again SHOT,SHOT]

Run make-cutout.py once first, so WORKDIR holds people.npy and shots.json. Then run this, then make-cutout.py again
with WORKDIR/things as its EXTRA folder. SAM2 is a folder with facebook/sam2.1-hiera-large from Hugging Face.
Marks sit on single frames; the model follows each one through its whole shot. It looks at a brightened copy of the
picture, which is never saved: the video itself is not touched. Shots that are already tracked are skipped.
Needs ffmpeg, numpy, opencv-python, and transformers and torch with a CUDA graphics card.
"""
import json, os, re, shutil, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
import cv2
import numpy as np

source, start, seconds, work, model = sys.argv[1:6]
again = {int(x) for x in sys.argv[sys.argv.index('--again') + 1].split(',')} if '--again' in sys.argv else set()
W, H = 1280, 720
THINGS = {'gold', 'donkey', 'goat', 'car', 'coffin', 'couch', 'pole', 'halter'}          # everything else is a person, and phones follow people
shots = json.load(open(f'{work}/shots.json'))['shots']
began = time.time()
disc = lambda r: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
read = lambda f: cv2.imread(f'{work}/frames/{f:04d}.jpg')


def load_marks():
    marks, strict, held = {}, set(), {}
    for line in open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'objects.txt'), encoding='utf8'):
        line = line.split('#')[0].strip()
        if not line: continue
        box = re.search(r'\[(.*?)\]', line); frame, name, *points = re.sub(r'\[.*?\]', '', line).split(); frame = int(frame)
        shot = next(i for i, (a, b) in enumerate(shots) if a <= frame < b)
        if name == 'strict': strict.add(shot); continue
        if name == 'hold': held[shot] = int(points[0]), frame; continue
        points = [(p[0] != '-', *map(float, p.lstrip('-').split(','))) for p in points]
        marks.setdefault(shot, {}).setdefault(name, {})[frame] = points, box and [float(v) for v in box[1].split(',')]
    return marks, strict, held


def brighten(im, k):
    lab = cv2.cvtColor(im, cv2.COLOR_BGR2LAB); lab[..., 0] = cv2.createCLAHE(2.0, (8, 8)).apply(lab[..., 0])
    return (255 * (cv2.cvtColor(lab, cv2.COLOR_LAB2BGR) / 255.) ** k).astype(np.uint8)


def refine(score, im):
    """Pulls the model's coarse outline onto the real edge in the picture."""
    p = 1 / (1 + np.exp(-np.clip(cv2.resize(score.astype(np.float32), (W, H), interpolation=cv2.INTER_CUBIC), -20, 20) * 1.2))
    g = np.sqrt(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255)
    blur = lambda x: cv2.boxFilter(x, -1, (15, 15), borderType=cv2.BORDER_REFLECT)
    mg, mp = blur(g), blur(p); a = (blur(g * p) - mg * mp) / (blur(g * g) - mg * mg + 1e-3); q = blur(a) * g + blur(mp - a * mg)
    hard, k = (p > .5).astype(np.uint8), np.ones((9, 9), np.uint8)
    return (np.clip((np.where(cv2.dilate(hard, k) > cv2.erode(hard, k), q, p) - .2) / .6, 0, 1) * 255).astype(np.uint8)


def track(marks):
    import torch
    from transformers import Sam2VideoModel, Sam2VideoProcessor
    from transformers.models.sam2_video import modeling_sam2_video as sam
    one_copy, store = {}, sam.Sam2VideoInferenceCache.cache_vision_features
    def slim(self, frame, features):                # the position maps are the same for every frame: keep one copy, not one each
        features['vision_pos_embeds'] = one_copy.setdefault('maps', features['vision_pos_embeds']); store(self, frame, features)
    sam.Sam2VideoInferenceCache.cache_vision_features = slim
    net = Sam2VideoModel.from_pretrained(model, torch_dtype=torch.float16, local_files_only=True).cuda().eval()
    ready = Sam2VideoProcessor.from_pretrained(model, local_files_only=True)
    mean, std = (torch.tensor(v).view(3, 1, 1) for v in ((.485, .456, .406), (.229, .224, .225)))
    for shot in sorted(marks):
        a, b = shots[shot]; folder = f'{work}/tracked/{shot:02d}'
        if os.path.isdir(folder) and shot not in again: continue
        shutil.rmtree(folder + '.part', ignore_errors=True); os.makedirs(folder + '.part')
        with ThreadPoolExecutor(10) as pool:
            ims = list(pool.map(read, range(a, b)))
            k = float(np.clip(np.log(.42) / np.log(max(np.median(np.stack([i[::8, ::8] for i in ims[::6]])) / 255, .02)), .45, 1))
            feed = lambda im: ((torch.from_numpy(cv2.resize(brighten(im, k), (1024, 1024), interpolation=cv2.INTER_AREA)[..., ::-1].copy()).permute(2, 0, 1).float() / 255 - mean) / std).half()
            session = sam.Sam2VideoInferenceSession(video=torch.stack(list(pool.map(feed, ims))), video_height=H, video_width=W, inference_device='cuda', inference_state_device='cuda', video_storage_device='cpu', dtype=torch.float16, max_vision_features_cache_size=b - a + 1)
            for name, at in marks[shot].items():
                session.reset_tracking_data(); score = np.full((b - a, 256, 256), -20, np.float32); first = min(at) - a
                for frame, (points, box) in sorted(at.items()):
                    more = {'input_boxes': [[[v * s / 100 for v, s in zip(box, (W, H, W, H))]]]} if box else {}
                    if points: more.update(input_points=[[[[x * W / 100, y * H / 100] for _, x, y in points]]], input_labels=[[[int(p) for p, _, _ in points]]])
                    ready.add_inputs_to_inference_session(inference_session=session, frame_idx=frame - a, obj_ids=1, original_size=(H, W), **more)
                for back in (False, True):
                    for out in net.propagate_in_video_iterator(session, start_frame_idx=first, reverse=back):
                        if not (back and out.frame_idx == first) and out.object_score_logits.item() > 0: score[out.frame_idx] = out.pred_masks[0, 0].float().cpu().numpy()
                list(pool.map(lambda i: cv2.imwrite(f'{folder}.part/{name}_{a + i:04d}.png', refine(score[i], ims[i])) if score[i].max() > 0 else None, range(b - a)))
        shutil.rmtree(folder, ignore_errors=True); os.replace(folder + '.part', folder)
        del session; torch.cuda.empty_cache(); print(f'{time.time() - began:4.0f}s shot {shot}: {", ".join(marks[shot])}', flush=True)


def tracked(shot, name, f):
    path = f'{work}/tracked/{shot:02d}/{name}_{f:04d}.png'
    return cv2.imread(path, 0) if os.path.exists(path) else np.zeros((H, W), np.uint8)


def without_specks(m, least):
    n, label, size, _ = cv2.connectedComponentsWithStats((m > .1).astype(np.uint8)); m[np.isin(label, [i for i in range(1, n) if size[i, 4] < least])] = 0


def join(marks, strict, held):
    first = np.load(f'{work}/people-first.npy', mmap_mode='r'); people = np.load(f'{work}/people.npy', mmap_mode='r+')
    near, inner = disc(6), disc(5)
    strap, thin, wide = disc(15), disc(8), disc(18)
    def one(job):
        shot, f = job; found = np.clip((np.array(first[f], np.float32) / 255 - .08) / .84, 0, 1); who, thing = np.zeros((2, H, W), np.float32)
        for name in marks.get(shot, {}):
            m = tracked(shot, name, f); since, until = held.get(shot, (f, f))
            if since < f <= until: m = np.maximum(m, tracked(shot, name, since))
            if name == 'gold' and m.mean() < 14: m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, strap)      # a strap lies across the chair
            if name == 'donkey' and m.any():                                                          # and the blue halter across the donkey
                im = cv2.GaussianBlur(read(f), (0, 0), 1.5).astype(np.int16); blue = cv2.GaussianBlur(((im[..., 0] > im[..., 2] + 12) * 255).astype(np.uint8), (0, 0), 1)
                m = np.maximum(cv2.morphologyEx(m, cv2.MORPH_CLOSE, thin), np.minimum(cv2.morphologyEx(m, cv2.MORPH_CLOSE, wide), blue))
            np.maximum(thing if name in THINGS else who, m.astype(np.float32) / 255, out=thing if name in THINGS else who)
        without_specks(found, 900); without_specks(who, 300); without_specks(thing, 300)
        if shot in strict: found *= cv2.GaussianBlur(cv2.dilate(np.maximum(who, thing), near), (0, 0), 3)
        # Nobody is see-through in the middle: whatever is half there and away from an edge becomes solid.
        m = np.maximum(found, who); core = cv2.erode(cv2.morphologyEx((m > .35).astype(np.uint8), cv2.MORPH_CLOSE, inner), inner).astype(np.float32)
        m = np.maximum(m, cv2.GaussianBlur(core, (0, 0), 2.2) * (cv2.boxFilter(m, -1, (25, 25)) > .45))
        people[f] = np.where(m > .004, (m * .84 + .08) * 255, 0).round().astype(np.uint8)
        if thing.any(): cv2.imwrite(f'{work}/things/{f:04d}.png', (thing * 255).astype(np.uint8))
    shutil.rmtree(f'{work}/things', ignore_errors=True); os.makedirs(f'{work}/things')
    with ThreadPoolExecutor(12) as pool: list(pool.map(one, [(k, f) for k, (a, b) in enumerate(shots) for f in range(a, b)]))
    people.flush()


if not os.path.isdir(f'{work}/frames'):
    os.makedirs(f'{work}/frames.part', exist_ok=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', start, '-t', seconds, '-i', source, '-vf', f'scale={W}:{H}:flags=area,fps=24', '-start_number', '0', '-q:v', '2', f'{work}/frames.part/%04d.jpg'], check=True)
    os.replace(f'{work}/frames.part', f'{work}/frames')
if not os.path.exists(f'{work}/people-first.npy'): shutil.copyfile(f'{work}/people.npy', f'{work}/people-first.npy')
marks, strict, held = load_marks()
track(marks); join(marks, strict, held)
print(f'{time.time() - began:4.0f}s done: {len(marks)} shots, {len(os.listdir(f"{work}/things"))} frames with things in front')

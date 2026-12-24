"""Rebuild levels.js after changing a song. Needs ffmpeg and numpy, plus beat_this (pip install beat-this) for the beats.

    python tools/make-levels.py levels.js track-01.mp3 track-02.m4a track-03.mp3

Songs must be in the same order as TRACKS in script.js. For each one it stores:
  peaks  160 loudness values for the waveform
  bands  7 frequency-band levels per frame, one per letter of the name
  hits   bass hits as [time in 1/100 s, strength 0-99, ...]
  beats  every beat in ms, starting on the first beat of a bar. The video cuts land on these.
  drops  the beats where the lettering shatters: where the bass comes back after a gap, and one now and then in between
"""
import json, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np

SR, FPS, WIN, BARS = 11025, 15, 1024, 160
DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
encode = lambda x: "".join(DIGITS[i] for i in np.clip(np.round(x * 63), 0, 63).astype(int))

def sound(path, rate):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-map", "0:a:0", "-ac", "1", "-ar", str(rate), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32)

def spectra(x, fps, win):
    n = int(len(x) / SR * fps)
    padded = np.pad(x, (win // 2, win))
    at = (np.arange(n) * SR / fps).astype(int)[:, None] + np.arange(win)
    return np.abs(np.fft.rfft(padded[at] * np.hanning(win), axis=1)), np.fft.rfftfreq(win, 1 / SR)

def band_levels(x):
    s, freq = spectra(x, FPS, WIN)
    edges, out = np.geomspace(35, 5200, 8), []
    for lo, hi in zip(edges, edges[1:]):
        pick = (freq >= lo) & (freq < hi)
        if not pick.any(): pick[np.argmin(abs(freq - (lo + hi) / 2))] = True
        e = np.sqrt((s[:, pick] ** 2).mean(1))
        quiet, loud = np.percentile(e, 12), np.percentile(e, 98)
        out.append(np.clip((e - quiet) / max(loud - quiet, 1e-9), 0, 1) ** .85)
    return np.array(out).T

def bass_hits(x, fps=100, gap=.26):
    s, freq = spectra(x, fps, 512)
    e = np.log1p(s[:, (freq >= 30) & (freq < 150)].sum(1))
    rise = np.maximum(0, e[4:] - e[:-4])
    rise = np.convolve(rise, np.ones(3) / 3, "same")
    local = np.convolve(rise, np.ones(150) / 150, "same")
    score = rise * np.clip(e[4:] / np.percentile(e, 95), 0, 1)
    top = np.percentile(score, 99)
    hits, last = [], -9
    for i in range(2, len(score) - 2):
        if score[i] == score[i - 2:i + 3].max() and rise[i] > local[i] * 1.5 and score[i] > top * .22 and (i / fps - last) > gap:
            hits += [i + 2, int(np.clip(score[i] / top, 0, 1) * 99)]; last = i / fps
    return hits

def find_beats(path):
    """Beats from a trained model, straightened out: it answers in steps of 20 ms, but songs keep steadier time than that."""
    try: from beat_this.inference import Audio2Beats
    except ImportError:
        print("beat_this is not installed: the video will not cut on the beat", file=sys.stderr); return []
    beats, bars = map(np.asarray, Audio2Beats(checkpoint_path="final0", device="cpu", dbn=False)(sound(path, 22050), 22050))
    gap = np.median(np.diff(beats)); n = np.r_[0, np.cumsum(np.round(np.diff(beats) / gap))].astype(int)
    for _ in range(3):
        line = np.polyfit(n, beats, 1); off = beats - np.polyval(line, n)
        if np.percentile(abs(off), 90) < .06: n, beats = n[abs(off) < .08], beats[abs(off) < .08]
    every = np.arange(n[-1] + 1); off = beats - np.polyval(line, n)
    lean = np.array([np.average(off, weights=np.exp(-((n - i) / 6.) ** 2) + 1e-9) for i in every])      # follow slow changes in tempo
    first = np.bincount(np.round((bars - line[1]) / line[0]).astype(int) % 4, minlength=4).argmax()
    out = (np.polyval(line, every) + lean)[first:]
    print(f"{path}: {60 / line[0]:.2f} BPM, {len(out)} beats", file=sys.stderr)
    return [int(round(b * 1000)) for b in out]

def find_drops(path, beats):
    if len(beats) < 48: return []
    x = sound(path, SR); bars = np.array(beats[::4]) / 1000; bass = []
    for a, b in zip(bars, np.r_[bars[1:], len(x) / SR]):
        part = x[int(a * SR):int(b * SR)]
        s, freq = np.abs(np.fft.rfft(part, max(len(part), 512))), np.fft.rfftfreq(max(len(part), 512), 1 / SR)
        bass.append(np.sqrt((s[(freq > 30) & (freq < 140)] ** 2).sum()) / max(len(part), 1))
    bass = np.array(bass); usual = np.array([np.median(bass[i % 4::4]) for i in range(len(bass))])       # basslines repeat every four bars
    full, last = bass / usual, len(bass) - 3
    drops = [i for i in range(4, last) if full[i - 1] < .72 and full[i] > .8]
    for i in range(8, last, 4):
        if full[i] > .8 and all(abs(i - d) >= 10 for d in drops): drops.append(i)
    print(f"{path}: drops at " + ", ".join(f"{bars[i]:.1f}s" for i in sorted(drops)), file=sys.stderr)
    return [i * 4 for i in sorted(drops)]

def analyse(path):
    x = sound(path, SR)
    rms = np.array([np.sqrt((c ** 2).mean()) for c in np.array_split(x, BARS)])
    hits = bass_hits(x); secs = len(x) / SR; strong = sum(h > 62 for h in hits[1::2])
    print(f"{path}: {secs:.0f}s, {len(hits)//2} hits ({len(hits)/2/secs:.2f}/s), {strong} strong", file=sys.stderr)
    return {"peaks": encode(rms / rms.max()), "bands": encode(band_levels(x).ravel()), "hits": hits}

with ThreadPoolExecutor() as pool: tracks = list(pool.map(analyse, sys.argv[2:]))
for track, path in zip(tracks, sys.argv[2:]): 
    track["beats"] = find_beats(path); track["drops"] = find_drops(path, track["beats"])
with open(sys.argv[1], "w", newline="\n") as f:
    f.write("// Generated by tools/make-levels.py from the songs. Rebuild it whenever a song changes.\n"
            "window.LEVELS=" + json.dumps({"fps": FPS, "tracks": tracks}, separators=(",", ":")) + ";\n")

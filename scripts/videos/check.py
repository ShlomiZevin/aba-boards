# Checks the ears can't do here (Claude can't hear): timing, pitch drops, the words, masculine / feminine.
#   python check.py <file> [<file> ...]        voice takes (.mp3) or finished videos (.mp4) -> <file>.check.txt (UTF-8)
# For every stretch of speech: when it is, its pitch (median / lowest) - a child's line that falls under 190 Hz sounds
# like an adult in the middle of the sentence: record it again. Then the Hebrew words with their times, and
# "sounds like": the same speech written as if it were English, where rotze (he) and rotza (she) look different.
import sys, subprocess, numpy as np
from faster_whisper import WhisperModel
def load(f): return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], capture_output=True).stdout, np.float32)
def pitch(x):
    o = []
    for i in range(0, len(x) - 1400, 480):
        w = x[i:i + 1400]
        if np.sqrt((w[:800] ** 2).mean()) < .025: continue
        d = np.array([((w[:1000] - w[k:k + 1000]) ** 2).sum() for k in range(200)]); n = d.copy(); n[0] = 1
        n[1:] = d[1:] * np.arange(1, 200) / np.maximum(1e-9, np.cumsum(d[1:]))
        k = next((k for k in range(28, 198) if n[k] < .2 and n[k] <= n[k + 1]), None)
        if k: o.append(16000 / k)
    return o
def stretches(x, gap=.3):
    e = np.array([np.sqrt((x[i:i + 320] ** 2).mean()) for i in range(0, len(x) - 320, 320)]); out = []
    for i in np.where(e > .06 * np.percentile(e, 95))[0]:
        if out and (i - out[-1][1]) * .02 < gap: out[-1][1] = i
        else: out.append([i, i])
    return [(a * .02, b * .02 + .02) for a, b in out if b > a + 3]
m = WhisperModel('large-v3', device='cpu', compute_type='int8')
for f in sys.argv[1:]:
    x = load(f); out = [f]
    if f.endswith('.mp3'):
        for a, b in stretches(x):
            p = pitch(x[int(a * 16000):int(b * 16000)])
            out.append(f'  {a:5.2f}-{b:5.2f}  pitch ' + (f'{np.median(p):.0f}, low {np.percentile(p, 10):.0f}' if p else '?'))
    s, _ = m.transcribe(x, language='he', word_timestamps=True); out.append('  words: ' + ' '.join(f'{w.word.strip()}[{w.start:.2f}]' for q in s for w in q.words))
    s, _ = m.transcribe(x, language='en', initial_prompt='Ani rotze, ani rotza, hu ochel, hi ochelet, mechoniyot, kubiyot.', temperature=0); out.append('  sounds like: ' + ' '.join(q.text.strip() for q in s))
    open(f + '.check.txt', 'w', encoding='utf8').write('\n'.join(out) + '\n'); print('wrote', f + '.check.txt')

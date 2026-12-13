"""Skor "Meja Bu Sari" (SiKasirAI). 120 BPM, D mayor, bar = 2 s dari 0.0, satu akord per bar.
A (0–14)  "ribet": marimba tersendat (diam di beat 3), pizz bass hanya di 1, akord vi–IV–I–V yang menggantung.
Jeda (14–16): musik berhenti total. Turn (16–18): pad naik ke A, glockenspiel saat logo pop.
B (18–64) "lancar": bed lengkap I–V–vi–IV, marimba dua nada di bawah narasi, frase tema di celah, clap di 2 & 4.
C (64–80.5) "semua": tema penuh + clap, glock untuk curtain call, timpani + akord saat judul mendarat, akord D ditahan sampai akhir.
Jalankan dari mana saja: LIB=<library> python audio/compose.py"""
import sys, os, json
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(os.path.join(HERE, '..'))
LIB = os.environ.get('LIB') or os.path.expanduser('~/lemo-opuscar')
sys.path.insert(0, LIB)
import numpy as np, soundfile as sf
from core.audio import sampler as S
from core.audio.sfx import SR, add, t_, env_exp

S.seed(7)
TL = json.load(open(os.path.join(ROOT, 'vo/timeline.json'), encoding='utf-8')); DUR = TL['dur']
BAR = 2.0; BEAT = .5
A_ = ['Bm', 'G', 'D', 'A', 'Bm', 'G', 'Em', None, 'A']                      # bar 0–8 (bar 7 = hening)
B_ = (['D', 'A', 'Bm', 'G', 'D', 'A', 'G', 'A'] * 3)[:23]                   # bar 9–31
C_ = ['G', 'A', 'Bm', 'A', 'D', 'G', 'A', 'D', 'D', 'D']                    # bar 32–41
CH = A_ + B_ + C_
PAD = {'D': ['A3', 'D4', 'F#4'], 'G': ['G3', 'B3', 'D4'], 'A': ['A3', 'C#4', 'E4'], 'Bm': ['B3', 'D4', 'F#4'], 'Em': ['G3', 'B3', 'E4']}
ROOT_ = {'D': 'D2', 'G': 'G2', 'A': 'A2', 'Bm': 'B2', 'Em': 'E2'}
HEAD = [(0, 'F#5', 1), (1, 'A5', .5), (1.5, 'B5', .5), (2, 'D6', 1), (3, 'C#6', .5), (3.5, 'A5', .5)]
ANS = [(0, 'B5', 1), (1, 'A5', .5), (1.5, 'F#5', .5), (2, 'A5', 2)]
TITLE = 36   # bar 36 = 72.0 s, judul jatuh
ev = []
def E(t, inst, p, d, v, pan=0., **kw): ev.append(dict(t=t, inst=inst, pitch=p, dur=d, vel=v, pan=pan, **kw))
for b, ch in enumerate(CH):
    t0 = b * BAR
    if t0 >= DUR or ch is None: continue
    sec = 'A' if b < 7 else 'T' if b == 8 else 'B' if b < 32 else 'C'
    tones = sorted(S.midi(p) + 12 for p in PAD[ch]); rt = ROOT_[ch]
    if sec == 'A':
        dur = min(BAR + .1, 14.0 - t0) if b == 6 else BAR + .1
        for i, p in enumerate(PAD[ch]): E(t0, 'violas' if i else 'cellos', p, dur, .16, [-.3, 0, .3][i], attack=.4, release=.3)
        # marimba yang tersendat: 1, &1, (diam di 3), &4 — terdengar "salah langkah"
        for bt, k in [(0, 2), (.5, 1), (3.5, 0)]:
            if t0 + bt * BEAT < 14.0: E(t0 + bt * BEAT, 'marimba', S.name(tones[k]), .3, .4, .1)
        E(t0, 'contrabass_pizz', rt, .45, .6, 0)
        for k in (0, 2, 3, 6): E(t0 + k * BEAT / 2, 'shaker', 'down' if k % 2 == 0 else 'up', None, .13, .35)
    elif sec == 'T':   # turn: pad yang naik dari hening ke A, siap mendarat di D saat logo pop (18.0)
        for i, p in enumerate(PAD['A']): E(t0 + .3, 'violas' if i else 'cellos', p, 1.9, .3, [-.3, 0, .3][i], attack=1.2, release=.2)
        E(t0 + 1.5, 'contrabass_pizz', 'A2', .4, .5)
    else:
        for i, p in enumerate(PAD[ch]): E(t0, 'violas' if i else 'cellos', p, BAR + .1, .24, [-.3, 0, .3][i], attack=.35, release=.6)
        phrase = None
        if sec == 'B' and b % 4 == 1: phrase = HEAD
        if sec == 'C' and b < TITLE: phrase = HEAD if b % 2 == 0 else ANS
        if b in (TITLE + 1, TITLE + 3): phrase = ANS
        if phrase:
            for (bt, n, d) in phrase: E(t0 + bt * BEAT, 'marimba', n, max(.18, d * BEAT), .6 if sec == 'B' else .74, .05); (d >= 1.5) and E(t0 + bt * BEAT, 'vibraphone', n, d * BEAT, .3, -.1)
        else:
            E(t0, 'marimba', S.name(tones[2]), .4, .42, .1); E(t0 + 2 * BEAT, 'marimba', S.name(tones[1]), .4, .36, .1)
        if b < 39:
            E(t0, 'contrabass_pizz', rt, .45, .74, 0); E(t0 + 2 * BEAT, 'contrabass_pizz', rt, .4, .58, 0)
            for k in range(8): E(t0 + k * BEAT / 2, 'shaker', 'down' if k % 2 == 0 else 'up', None, .17 + (.06 if k % 2 == 0 else 0), .35)
            for k in (1, 3): E(t0 + k * BEAT, 'claps', 'solo', None, .26 if sec == 'B' else .36, -.2)
def chordhit(t, ch, v=.5):
    for p in PAD[ch]: E(t, 'violins_pizz', S.name(S.midi(p) + 12), .3, v, .2)
# aksen pada gambar
E(11.0, 'timpani', 'B1', 1.0, .5, 0)                                           # silang merah slam
E(18.0, 'glockenspiel', 'D6', 1.2, .42, .2); chordhit(18.0, 'D', .4); E(18.0, 'sus_cymbal', 'hit', None, .18)   # logo pop
for k, t in enumerate([24.3, 28.3, 34.3, 40.3, 46.3, 52.3, 58.3]): E(t, 'glockenspiel', ['A5', 'B5', 'D6', 'E6', 'F#6', 'A6', 'B6'][k], .8, .26, .2)   # badge 1–7
E(31.5, 'glockenspiel', 'F#6', 1.0, .36, .2); chordhit(31.5, 'Bm', .35)        # LUNAS
E(44.5, 'glockenspiel', 'A6', 1.0, .34, .2)                                     # tersinkron
E(55.75, 'glockenspiel', 'D7', 1.0, .3, .2)                                     # piala
E(61.5, 'timpani', 'D2', 1.0, .45, 0)                                           # gembok
E(64.0, 'sus_cymbal', 'hit', None, .22)                                         # tarik mundur
for k in range(11): E(68.75 + k * .125, 'glockenspiel', ['A5', 'D6', 'F#6', 'A6'][k % 4], .5, .2 + .01 * k, -.3 + .06 * k)   # curtain call
TL_ = 72.25
E(TL_, 'timpani', 'D2', 2.5, .5); E(TL_, 'sus_cymbal', 'hit', None, .26); chordhit(TL_, 'D', .42)
FIN = 78.5
for p in ['D4', 'F#4', 'A4', 'D5']: E(FIN, 'vibraphone', p, DUR - FIN - .3, .3, 0)
for p in ['D3', 'A3']: E(FIN, 'horn', p, DUR - FIN - .3, .28, 0, attack=.3, release=.5)
E(FIN, 'contrabass', 'D2', DUR - FIN - .3, .38, 0, attack=.2, release=.5)
mus = S.render(ev, dur=DUR)
def kick(v):
    d = .22; tt = t_(d); f = 62 + 70 * np.exp(-tt / .03)
    return (np.sin(2 * np.pi * np.cumsum(f) / SR) * env_exp(d, .07) * v).astype(np.float32)
for b, ch in enumerate(CH):
    if ch is None or b == 8 or b >= 39 or b * BAR >= DUR: continue
    for k in ((0,) if b < 7 else (0, 2)): add(mus, kick(.3 if b < 7 else (.36 if k == 0 else .26)), b * BAR + k * BEAT, 1, 0)
for t in (11.0, 18.0, 61.5, TL_): add(mus, kick(.5), t, 1, 0)
mus = S.room(mus, size=.32, mix=.12)
# hening yang benar-benar hening: 14.05–16.0 (ekor reverb dipotong halus)
a, z = int(14.0 * SR), int(16.0 * SR); r = int(.12 * SR)
mus[a:a + r] *= np.linspace(1, 0, r)[:, None] ** 2; mus[a + r:z] = 0
fade = int(.5 * SR); mus[-fade:] *= np.linspace(1, 0, fade)[:, None] ** 2
mus *= .5 / max(1e-9, np.abs(mus).max())
os.makedirs(os.path.join(ROOT, 'music'), exist_ok=True)
sf.write(os.path.join(ROOT, 'music/score.wav'), mus[:int(DUR * SR)], SR, subtype='PCM_24')
har = [{'bar': b, 't0': b * BAR, 'chord': ch or 'A', 'notes': [S.midi(p) for p in PAD[ch or 'A']], 'root': S.midi(ROOT_[ch or 'A'])} for b, ch in enumerate(CH)]
json.dump(har, open(os.path.join(ROOT, 'music/harmony.json'), 'w'))
print('score', mus.shape, 'peak', float(np.abs(mus).max()))
open(os.path.join(ROOT, 'music/credits.txt'), 'w', encoding='utf-8').write('\n'.join(map(str, S.credits(sorted({e['inst'] for e in ev})))))
print(S.credits(sorted({e['inst'] for e in ev})))

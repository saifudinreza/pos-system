"""Letakkan baris narasi di jam film dan tulis src/vo.js + vo/timeline.json.
Tiap baris punya waktu mulai tetap (detik film), disusun di grid 120 BPM (bar = 2 s) supaya whip kamera jatuh di downbeat.
Jalankan: python audio/vo_timeline.py  (membaca vo/lines.json dan vo/dur.json)"""
import json, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
L = json.load(open(os.path.join(ROOT, 'vo/lines.json'), encoding='utf-8'))
D = json.load(open(os.path.join(ROOT, 'vo/dur.json'), encoding='utf-8'))
# A: masalah (0–14) · jeda hening (14–16) · turn (16–24) · B: tujuh stasiun fitur, satu tiap 3 bar (24–64) · C: semua + CTA (64–80.5)
START = {'v01': 1.0, 'v02': 6.0, 'v03': 10.5, 'v04': 18.6, 'v05': 24.5, 'v06': 28.5, 'v07': 34.5, 'v08': 40.5,
         'v09': 46.5, 'v10': 52.5, 'v11': 58.5, 'v12': 64.6, 'v13': 68.4, 'v14': 72.8}
DUR = 80.5
out = []
for l in L:
    t0 = START[l['id']]; t1 = round(t0 + D[l['id']], 3)
    out.append({'id': l['id'], 't0': t0, 't1': t1, 'zh': l['text'], 'en': ''})
for a, b in zip(out, out[1:]):
    assert a['t1'] + .25 <= b['t0'], f"{a['id']} ({a['t1']}) bertabrakan dengan {b['id']} ({b['t0']})"
assert out[-1]['t1'] + 1.5 <= DUR
js = '// Baris narasi di jam film (dibuat oleh audio/vo_timeline.py). t0/t1 = awal/akhir ucapan; zh = teks yang diucapkan (Bahasa Indonesia).\n'
js += f'export const DUR = {DUR};\nexport const VO = ' + json.dumps(out, ensure_ascii=False, indent=1) + ';\n'
open(os.path.join(ROOT, 'src/vo.js'), 'w', encoding='utf-8').write(js)
json.dump({'dur': DUR, 'lines': out}, open(os.path.join(ROOT, 'vo/timeline.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
for o in out: print(o['id'], o['t0'], o['t1'], o['zh'])

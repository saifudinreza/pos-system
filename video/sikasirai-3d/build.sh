#!/bin/sh
# Satu perintah: "Meja Bu Sari" (SiKasirAI, gaya Tabletop App Flythrough dari Lemo-Opuscar) → sikasirai-3d.mp4
#   sh video/sikasirai-3d/build.sh            render penuh (20 sub-frame per frame)
#   N=8 sh video/sikasirai-3d/build.sh        draf lebih cepat
# Langkah: narasi (edge-tts id-ID, dicek Whisper) → jam narasi → event & kecepatan kamera → skor, foley, mix → gambar → master → cek waktu baca → poster + srt.
# Narasi butuh internet (edge-tts). Font: Google Fonts (OFL) di fonts/.
set -e
LIB=${LIB:-$HOME/lemo-opuscar}
export LIB
HERE=$(cd "$(dirname "$0")" && pwd)
[ -f "$LIB/core/render/video.mjs" ] || { echo "set LIB ke folder library Lemo-Opuscar"; exit 1; }
PY="$LIB/.venv/bin/python"; [ -x "$PY" ] || PY="$LIB/.venv/Scripts/python.exe"
export PYTHONIOENCODING=utf-8
NAME=sikasirai-3d
FPS=30
N=${N:-20}
POSTER=75.5
cd "$LIB"
mkdir -p "$HERE/out"

# narasi: baris dicek satu per satu sampai Whisper cocok
"$PY" core/tts/tts_zh.py "$HERE/vo/lines.json" "$HERE/vo" --voice id-ID-GadisNeural --rate +8%
"$PY" core/tts/asr_check.py "$HERE/vo/lines.json" "$HERE/vo" --lang id
"$PY" "$HERE/audio/vo_timeline.py"
DUR=$("$PY" -c "import json;print(json.load(open(r'$HERE/vo/timeline.json',encoding='utf-8'))['dur'])"); export DUR

# event & kecepatan kamera dari halaman, lalu skor, foley, mix (±−16 LUFS sebelum master)
node core/render/events.mjs "$HERE" --out "$HERE/out/events.json"
node "$HERE/tools/camspeed.mjs" "$HERE/out/camspeed.json"
"$PY" "$HERE/audio/compose.py"
"$PY" "$HERE/audio/foley.py" "$HERE/out/events.json" "$HERE/out/camspeed.json" "$HERE/music/harmony.json" "$HERE/out/sfx.wav"
"$PY" "$HERE/audio/mix.py" "$HERE/music/score.wav" "$HERE/out/sfx.wav" "$HERE/out/mix.wav" -4

# gambar dan master (mux.sh menaikkan mix ke −14 LUFS)
node core/render/video.mjs "$HERE" --fps $FPS --workers 3 --q "n=$N" --out "$HERE/out/video.mp4"
sh core/render/mux.sh "$HERE/out/video.mp4" "$HERE/out/mix.wav" "$HERE/$NAME.mp4" $FPS 0

# waktu baca teks di dunia (window.TEXTS)
node core/render/readcheck.mjs "$HERE" > "$HERE/out/readcheck.txt" && echo "readcheck ok" || { tail -20 "$HERE/out/readcheck.txt"; exit 1; }

# poster dan subtitle (.srt terpisah, karena subtitle juga dibakar ke gambar)
ffmpeg -v error -y -ss $POSTER -i "$HERE/$NAME.mp4" -frames:v 1 -q:v 2 "$HERE/poster.jpg"
"$PY" -c "import json;L=json.load(open(r'$HERE/vo/timeline.json',encoding='utf-8'))['lines'];json.dump([{'t0':l['t0'],'t1':l['t1']+.3,'text':l['zh']} for l in L],open(r'$HERE/out/cues.json','w',encoding='utf-8'),ensure_ascii=False)"
"$PY" core/render/srt.py "$HERE/out/cues.json" "$HERE/subtitles_id.srt"
echo "selesai: $HERE/$NAME.mp4"

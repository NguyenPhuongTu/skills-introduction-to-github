#!/bin/sh
# Nén file giọng: cắt khoảng lặng đầu/cuối, mono 24 kHz, 32 kbps (giọng nói vẫn rõ, file nhỏ hơn khoảng một nửa).
# Dùng: tools/compress-voices.sh <thư mục mp3 gốc> docs/voices
set -e
SRC="$1"; DST="$2"
find "$SRC" -name '*.mp3' | while read -r f; do
  rel="${f#$SRC/}"; out="$DST/$rel"
  [ -s "$out" ] && continue
  mkdir -p "$(dirname "$out")"
  ffmpeg -nostdin -v error -y -i "$f" -af "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.03,areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.06,areverse" -ac 1 -ar 24000 -b:a 32k "$out.tmp.mp3" && mv "$out.tmp.mp3" "$out"
done

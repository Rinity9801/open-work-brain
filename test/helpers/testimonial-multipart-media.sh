#!/bin/sh
# Synthetic portrait H.264/AAC media for the local multipart browser test.
# The large MP4 has >96 MiB of encoded data. The MOV tests the exact 900 MB
# boundary using the same playable tracks plus a legitimate QuickTime free box.
set -eu
dir=${1:?supply a fresh media directory}; mkdir -p "$dir"
ff() { ffmpeg -nostdin -hide_banner -loglevel error -y "$@"; }
ff -f lavfi -i 'testsrc2=s=360x640:r=24:d=2' -f lavfi -i 'sine=frequency=440:duration=2' -c:v libx264 -preset ultrafast -pix_fmt yuv420p -c:a aac -movflags +faststart "$dir/small.mp4"
ff -f lavfi -i 'testsrc2=s=360x640:r=24:d=15' -f lavfi -i 'sine=frequency=440:duration=15' -c:v libx264 -preset ultrafast -b:v 62M -minrate 62M -maxrate 62M -bufsize 4M -x264-params 'nal-hrd=cbr' -pix_fmt yuv420p -c:a aac -movflags +faststart "$dir/large.mp4"
ff -i "$dir/small.mp4" -c copy -movflags +faststart "$dir/boundary.mov"
python3 - "$dir" <<'PY'
import os,struct,sys
p=os.path.join(sys.argv[1],'boundary.mov')
assert os.path.getsize(os.path.join(sys.argv[1],'large.mp4')) > 96*1024**2
target=900_000_000
with open(p,'ab') as f:
    free=target-f.tell()
    f.write(struct.pack('>I4s',free,b'free'))
    f.truncate(target)
# Distinct markers inside the free box make misplaced or repeated parts detectable.
with open(p,'r+b') as f:
    for offset in range(16*1024**2,target,16*1024**2):
        f.seek(offset)
        f.write(struct.pack('>Q',offset))
assert os.stat(p).st_size==target
PY
for f in "$dir/small.mp4" "$dir/large.mp4" "$dir/boundary.mov"; do ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,width,height -show_entries format=size,duration -of compact "$f"; done

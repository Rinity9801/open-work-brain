#!/bin/sh
# Generate disposable, synthetic video and audio. No people or recordings are used.
set -eu
dir=${1:?supply a destination folder}; mkdir -p "$dir"
ff() { ffmpeg -nostdin -hide_banner -loglevel error -y "$@"; }
ff -f lavfi -i 'testsrc2=s=360x640:r=24:d=2' -f lavfi -i 'sine=frequency=440:duration=2' -c:v libx264 -preset ultrafast -pix_fmt yuv420p -c:a aac -movflags +faststart "$dir/iphone.mov"
ff -i "$dir/iphone.mov" -c copy -movflags +faststart "$dir/gallery.mp4"
ff -i "$dir/iphone.mov" -c copy -f 3gp "$dir/phone.3gp"
ff -i "$dir/iphone.mov" -c:v libvpx-vp9 -deadline realtime -cpu-used 8 -b:v 250k -c:a libopus -b:a 24k "$dir/camera.webm"
ff -f lavfi -i 'testsrc2=s=720x1280:r=30:d=12' -f lavfi -i 'sine=frequency=660:duration=12' -c:v libx264 -preset ultrafast -b:v 26M -minrate 26M -maxrate 26M -bufsize 4M -x264-params 'nal-hrd=cbr' -pix_fmt yuv420p -c:a aac -movflags +faststart "$dir/phone-large.mp4"

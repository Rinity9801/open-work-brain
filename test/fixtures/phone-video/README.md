# Phone video format fixtures

These short clips contain synthetic colors and no personal data. Tests use them directly without an encoder at runtime.

FFmpeg generated blue.mov, blue.3gp, blue.3g2 and blue.webm using the color source at 64 × 48, five frames per second, for 0.4 seconds. The three ISO containers use libx264, while WebM uses libvpx. FFmpeg remuxed blue.mov with `-c copy -movflags +faststart` to create faststart.mp4. FFprobe identified two video packets in each of these clips.

Desktop Chromium's MediaRecorder generated recording.webm from a 64 × 48 canvas alternating blue and navy. It used `video/webm;codecs=vp8` with a 100 ms timeslice. FFprobe identified six VP8 video packets. This covers the browser's streaming container layout.

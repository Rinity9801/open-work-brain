export function checkPhoto(image, mode = "scene") {
    const { width: w, height: h, data } = image;
    if (!Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w < 1 || h < 1 ||
        !(data instanceof Uint8Array || data instanceof Uint8ClampedArray) || data.length !== 4 * w * h)
        throw new RangeError("Expected an RGBA8 image with matching dimensions.");
    const tips = [];
    // Build a bounded luminance grid. Average four samples in each cell.
    const scale = Math.min(1, 320 / Math.max(w, h)), W = Math.max(1, Math.round(w * scale)), H = Math.max(1, Math.round(h * scale));
    const gray = new Uint8Array(W * H), hist = new Uint32Array(256);
    function luma(x, y) {
        const i = 4 * (Math.min(h - 1, Math.floor(y)) * w + Math.min(w - 1, Math.floor(x)));
        return (54 * data[i] + 183 * data[i + 1] + 19 * data[i + 2]) / 256;
    }
    for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
            const x1 = (x + .25) * w / W, x2 = (x + .75) * w / W, y1 = (y + .25) * h / H, y2 = (y + .75) * h / H;
            const v = Math.round((luma(x1, y1) + luma(x2, y1) + luma(x1, y2) + luma(x2, y2)) / 4);
            gray[y * W + x] = v;
            hist[v]++;
        }
    function percentile(q) { let count = 0; for (let i = 0; i < 256; i++) {
        count += hist[i];
        if (count >= Math.ceil(q * gray.length))
            return i;
    } return 255; }
    const lo = percentile(.10), hi = percentile(.90);
    const exposure = hi < 52 ? "dark" : lo > 225 ? "bright" : "no-warning";
    if (exposure === "dark")
        tips.push("The frame is mostly dark. Check that the detail you need is visible.");
    if (exposure === "bright")
        tips.push("The frame is mostly bright. Check that highlights still show detail.");
    let edges = 0, bends = 0, n = 0, totalEdge = 0;
    for (let y = 1; y < H - 1; y++)
        for (let x = 1; x < W - 1; x++) {
            const i = y * W + x, a = gray[i - 1], b = gray[i + 1], c = gray[i - W], d = gray[i + W], v = gray[i];
            const e = (Math.abs(v - a) + Math.abs(v - b) + Math.abs(v - c) + Math.abs(v - d)) / 2;
            totalEdge += e;
            n++;
            if (e <= 3)
                continue;
            edges += e;
            bends += Math.abs(a + b - 2 * v) + Math.abs(c + d - 2 * v);
        }
    const enough = Math.min(W, H) >= 48 && n > 0 && edges > 0 && totalEdge / n >= 1.4;
    const sharpness = !enough ? "uncertain" : bends / edges < .50 ? "possibly-soft" : "detail-detected";
    if (sharpness === "possibly-soft")
        tips.push("Edges look soft. Hold the phone steady and tap the subject to focus.");
    let framing = mode === "page" ? "uncertain" : "manual";
    if (mode === "page" && Math.min(W, H) >= 48 && hi - lo >= 60) {
        const threshold = (lo + hi) / 2;
        let minX = W, maxX = -1, minY = H, maxY = -1, filled = 0;
        for (let i = 0; i < gray.length; i++)
            if (gray[i] > threshold) {
                const x = i % W, y = Math.floor(i / W);
                minX = Math.min(x, minX);
                maxX = Math.max(x, maxX);
                minY = Math.min(y, minY);
                maxY = Math.max(y, maxY);
                filled++;
            }
        const bw = maxX - minX + 1, bh = maxY - minY + 1;
        // A light, roughly rectangular candidate on darker backing. Inconclusive otherwise.
        if (bw >= .3 * W && bh >= .3 * H && filled / (bw * bh) > .74 && filled / gray.length < .91) {
            framing = minX <= .025 * W || minY <= .025 * H || W - 1 - maxX <= .025 * W || H - 1 - maxY <= .025 * H ? "near-edge" : "margin-detected";
        }
    }
    if (framing === "near-edge")
        tips.push("The page may touch the edge. Leave space around all four corners.");
    if (framing === "uncertain")
        tips.push("Check all four corners yourself. A contrasting surface helps.");
    if (framing === "manual")
        tips.push("Check that the requested place or subject is fully visible.");
    if (sharpness === "uncertain")
        tips.push("Too little detail to judge focus. Zoom in on the part that matters.");
    return { exposure, sharpness, framing, tips };
}

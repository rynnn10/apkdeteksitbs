/* Updated: Rabu, 16-07-2026 10:00 WIB | v2.6.6 | Add nonMaxSuppress() — dedupe overlapping boxes */
// Pure letterbox/box math, split out from model_loader.js so it's testable without
// tf.js or DOM (see yolo_geometry.test.mjs).

export function letterboxParams(srcW, srcH, target) {
  const scale = Math.min(target / srcW, target / srcH);
  const drawW = Math.round(srcW * scale);
  const drawH = Math.round(srcH * scale);
  return {
    scale,
    drawW,
    drawH,
    padX: (target - drawW) / 2,
    padY: (target - drawH) / 2,
  };
}

export function clamp01(n) {
  return Math.min(Math.max(n, 0), 1);
}

// Maps a YOLO box (in letterboxed-canvas pixel space) back to normalized [0,1]
// coordinates in the original image.
export function mapBoxToOriginal(x1, y1, x2, y2, { scale, padX, padY, srcW, srcH }) {
  return {
    x1: clamp01((x1 - padX) / scale / srcW),
    y1: clamp01((y1 - padY) / scale / srcH),
    x2: clamp01((x2 - padX) / scale / srcW),
    y2: clamp01((y2 - padY) / scale / srcH),
  };
}

function boxArea(b) {
  return Math.max(0, b.x2 - b.x1) * Math.max(0, b.y2 - b.y1);
}

function intersection(a, b) {
  const x1 = Math.max(a.x1, b.x1);
  const y1 = Math.max(a.y1, b.y1);
  const x2 = Math.min(a.x2, b.x2);
  const y2 = Math.min(a.y2, b.y2);
  return Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
}

function iou(a, b) {
  const inter = intersection(a, b);
  const union = boxArea(a) + boxArea(b) - inter;
  return union <= 0 ? 0 : inter / union;
}

// Plain IoU divides by the UNION of both boxes, so it under-counts overlap when
// one box is much bigger than the other (e.g. one detection spans a whole TBS
// bunch, another only covers part of it) — exactly the pattern seen in real
// on-device results (a wide box + a narrower box both drawn over the same
// bunch). Intersection-over-smaller-box catches that: if the small box is
// almost entirely inside the big one, this is close to 1 regardless of the
// size difference.
function intersectionOverMin(a, b) {
  const inter = intersection(a, b);
  const minArea = Math.min(boxArea(a), boxArea(b));
  return minArea <= 0 ? 0 : inter / minArea;
}

// Greedy cross-class NMS: the model's own baked-in NMS only suppresses duplicates
// within the same class, so one fruit predicted as two different ripeness classes
// (e.g. "matang" and "kurang_matang") produces two overlapping boxes that survive.
// This is a second dedup pass, ignoring class, keeping the highest-confidence box
// in each overlapping cluster. Two separate thresholds because they answer two
// different questions: iouThreshold ("do these two boxes cover roughly the same
// area?") and containThreshold ("is one box basically sitting inside the other,
// even though their sizes differ a lot?").
export function nonMaxSuppress(detections, iouThreshold = 0.5, containThreshold = 0.7) {
  const sorted = [...detections].sort((a, b) => b.confidence - a.confidence);
  const kept = [];
  for (const det of sorted) {
    const isDuplicate = kept.some(
      (k) => iou(k.bbox, det.bbox) >= iouThreshold || intersectionOverMin(k.bbox, det.bbox) >= containThreshold
    );
    if (!isDuplicate) kept.push(det);
  }
  return kept;
}

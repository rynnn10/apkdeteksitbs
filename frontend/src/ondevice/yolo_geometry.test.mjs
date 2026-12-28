// Run: node frontend/src/ondevice/yolo_geometry.test.mjs
import assert from "node:assert";
import { letterboxParams, mapBoxToOriginal, clamp01, nonMaxSuppress, addTileExtras, tileBoxToFull } from "./yolo_geometry.js";

// Portrait image (typical phone photo, 1080x1920): fits height, pads left/right.
{
  const p = letterboxParams(1080, 1920, 640);
  assert.strictEqual(p.padY, 0);
  assert.ok(p.padX > 0);
  const box = mapBoxToOriginal(140, 0, 500, 640, { ...p, srcW: 1080, srcH: 1920 });
  assert.strictEqual(box.x1, 0);
  assert.strictEqual(box.y1, 0);
  assert.ok(Math.abs(box.x2 - 1) < 1e-9);
  assert.strictEqual(box.y2, 1);
}

// Landscape image (1280x720) letterboxed into a 640 square: fits width, pads top/bottom.
{
  const p = letterboxParams(1280, 720, 640);
  assert.strictEqual(p.scale, 0.5);
  assert.strictEqual(p.drawW, 640);
  assert.strictEqual(p.drawH, 360);
  assert.strictEqual(p.padX, 0);
  assert.strictEqual(p.padY, 140);
}

// A box drawn at the letterboxed image's exact edges maps back to the full original frame.
{
  const p = letterboxParams(1280, 720, 640);
  const box = mapBoxToOriginal(0, 140, 640, 500, { ...p, srcW: 1280, srcH: 720 });
  assert.strictEqual(box.x1, 0);
  assert.strictEqual(box.y1, 0);
  assert.strictEqual(box.x2, 1);
  assert.ok(Math.abs(box.y2 - 1) < 1e-9);
}

// Square image needs no padding at all.
{
  const p = letterboxParams(640, 640, 640);
  assert.strictEqual(p.padX, 0);
  assert.strictEqual(p.padY, 0);
  assert.strictEqual(p.scale, 1);
}

// Out-of-range coords get clamped into [0,1], never left dangling.
assert.strictEqual(clamp01(-5), 0);
assert.strictEqual(clamp01(5), 1);
assert.strictEqual(clamp01(0.5), 0.5);

// Two heavily-overlapping boxes (same fruit, two different guessed classes) -> only
// the higher-confidence one survives.
{
  const dets = [
    { confidence: 90, bbox: { x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.5 } },
    { confidence: 60, bbox: { x1: 0.12, y1: 0.12, x2: 0.52, y2: 0.52 } }, // near-identical box
    { confidence: 80, bbox: { x1: 0.6, y1: 0.6, x2: 0.9, y2: 0.9 } }, // unrelated, far away
  ];
  const kept = nonMaxSuppress(dets, 0.5);
  assert.strictEqual(kept.length, 2);
  assert.strictEqual(kept[0].confidence, 90);
  assert.strictEqual(kept[1].confidence, 80);
}

// Same TBS bunch, two very different-sized boxes (a tall box spanning the whole
// bunch + a small box nested inside it) — plain IoU is low here because the union
// is dominated by the big box, but the small box is basically entirely contained
// in the big one, so it should still count as a duplicate.
{
  const dets = [
    { confidence: 90, bbox: { x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.9 } }, // big, spans the bunch
    { confidence: 60, bbox: { x1: 0.15, y1: 0.5, x2: 0.35, y2: 0.7 } }, // small, nested inside
    { confidence: 80, bbox: { x1: 0.6, y1: 0.6, x2: 0.9, y2: 0.9 } }, // unrelated, far away
  ];
  const kept = nonMaxSuppress(dets, 0.5, 0.7);
  assert.strictEqual(kept.length, 2);
  assert.strictEqual(kept[0].confidence, 90);
  assert.strictEqual(kept[1].confidence, 80);
}

// tiles: only confident, non-overlapping, non-"Janjang kosong" boxes get added
{
  const box = (x1, x2) => ({ x1, y1: 0, x2, y2: 0.5 });
  const base = [{ confidence: 80, bbox: box(0, 0.4) }];
  const out = addTileExtras(base, [
    { confidence: 90, bbox: box(0.05, 0.3) }, // piece of the found bunch
    { confidence: 70, bbox: box(0.5, 0.9) }, // new
    { confidence: 40, bbox: box(0.92, 1) }, // too unsure
    { confidence: 79, bbox: box(0.42, 0.48), label: "Janjang kosong" },
  ]);
  assert.deepStrictEqual(out.map((d) => d.confidence), [80, 70]);
  assert.deepStrictEqual(tileBoxToFull({ x1: 0, y1: 0, x2: 1, y2: 1 }, [0.4, 0]), { x1: 0.4, y1: 0, x2: 1, y2: 0.6 });
}

console.log("yolo_geometry: all checks passed");

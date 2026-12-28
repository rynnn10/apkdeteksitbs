/* Updated: Kamis, 16-07-2026 12:00 WIB | v2.6.8 | Higher-quality canvas resize (imageSmoothingQuality=high) so on-device preprocessing is closer to Ultralytics' own resize, for better box precision */
import * as tf from "@tensorflow/tfjs";
import * as ort from "onnxruntime-web/wasm";
import { letterboxParams, mapBoxToOriginal, nonMaxSuppress, addTileExtras, tileBoxToFull, TILE, TILE_ORIGINS } from "./yolo_geometry";

// ONNX Runtime Web (CPU, fp32) is the on-device engine: TF.js WebGL computed the
// retrained model wrongly on Mali-G57 (every score 0.00). numThreads=1 because
// threaded WASM needs cross-origin isolation, unavailable under file://.
// The .wasm is handed over as bytes (see getOnnxSession): fetch() fails on file://.
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;

// TF.js's WebGL backend defaults to fp16 textures on mobile-class GPUs (for
// speed/memory), while the backend's PyTorch inference runs full fp32 — for a
// marginal/borderline detection this precision loss can push a box's confidence
// just under the model's own baked-in NMS threshold (conf=0.25, baked at TF.js
// export time, see AGENTS.md) before it ever reaches our JS code, which no
// runtime threshold tweak on our side can recover. Forcing fp32 textures trades
// a bit of speed/memory for matching the server's numerical precision more closely.
tf.env().set("WEBGL_FORCE_F16_TEXTURES", false);

const IMG_SIZE = 224;
const MODEL_DIR = "./model_tfjs";
// ponytail: mirrors backend/model_handler.py's CLASSIFIER_CONF_THRESHOLD so on-device
// rejects weak guesses the same way the server does, instead of showing a confident wrong label.
const CONF_THRESHOLD = 60.0;
const CLASS_LABELS = [
  "mentah",
  "kurang_matang",
  "matang",
  "terlalu_matang",
  "busuk",
];

// --- ONNX YOLO detector (experimental, tried before the TF.js one) ------
const ONNX_MODEL_PATH = "./model_onnx_yolo/best.onnx";

// --- YOLO detector (multi-box, matches server mode) ---------------------
const YOLO_MODEL_DIR = "./model_tfjs_yolo";
const YOLO_IMG_SIZE = 640;
// Matches backend/model_handler.py's YOLO_CONF_THRESHOLD (0.25) exactly — these
// had drifted apart (0.4, then 0.3) across earlier tuning passes, which is one
// concrete reason on-device boxes looked less precise/complete than server:
// it was rejecting boxes the server would have kept.
//
// YOLO_NMS_IOU is NOT the same knob as the backend's NMS: the backend's
// Ultralytics call runs per-class NMS (dedupes two boxes only if they predict
// the SAME class), while this is a separate cross-class pass whose whole job
// is catching one fruit that got labeled as two different classes at once
// (see nonMaxSuppress() in yolo_geometry.js). v2.9.6 wrongly set this to
// match the backend's per-class default (0.7) — that made this pass LESS
// aggressive and let more duplicate boxes on the same TBS through, which is
// the opposite of what it's for. Back to a stricter 0.5, plus
// YOLO_NMS_CONTAIN below to also catch same-object boxes of very different
// sizes that plain IoU misses.
const YOLO_CONF_THRESHOLD = 0.25;
const YOLO_NMS_IOU = 0.5;
const YOLO_NMS_CONTAIN = 0.7;
// Must match the class order in backend/model_output/labels.txt at export time —
// the exported graph has no label metadata, so this order is load-bearing.
// If yolov8_tbs.pt is retrained with different classes, update both files together.
const YOLO_LABELS = [
  "Janjang kosong",
  "Kurang masak",
  "TBS abnormal",
  "TBS masak",
  "TBS mentah",
  "Terlalu masak",
];
// ponytail: same Roboflow -> internal-key mapping as backend/model_handler.py's
// ROBOFLOW_TO_INTERNAL — duplicated because the frontend has no access to the
// Python module; keep both in sync if class names change.
const ROBOFLOW_TO_INTERNAL = {
  "TBS mentah": "mentah",
  "TBS masak": "matang",
  "Kurang masak": "kurang_matang",
  "Terlalu masak": "terlalu_matang",
  "TBS abnormal": "busuk",
  "Janjang kosong": "busuk",
};

const REKOMENDASI_MAP = {
  mentah: "Tidak layak panen. Tunggu 7-10 hari lagi",
  kurang_matang: "Belum optimal. Tunggu 3-5 hari lagi",
  matang: "Layak panen! Kematangan optimal",
  terlalu_matang: "Terlalu matang. Segera panen/reject",
  busuk: "Tolak! Tidak layak olah",
};

const WARNA_MAP = {
  mentah: "#DC2626",
  kurang_matang: "#D97706",
  matang: "#16A34A",
  terlalu_matang: "#EA580C",
  busuk: "#6B21A8",
};

const BG_WARNA_MAP = {
  mentah: "#FEE2E2",
  kurang_matang: "#FEF3C7",
  matang: "#DCFCE7",
  terlalu_matang: "#FFEDD5",
  busuk: "#F3E8FF",
};

const ICON_MAP = {
  mentah: "❌",
  kurang_matang: "⚠️",
  matang: "✅",
  terlalu_matang: "🔶",
  busuk: "🚫",
};

const KELAS_EN_MAP = {
  mentah: "Unripe",
  kurang_matang: "Underripe",
  matang: "Ripe",
  terlalu_matang: "Overripe",
  busuk: "Rotten/Abnormal",
};

// XHR-based file reader (works on file:// protocol, unlike fetch)
function readFile(path) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("GET", path, true);
    xhr.responseType = "arraybuffer";
    xhr.onload = () => {
      if (xhr.status === 0 || xhr.status === 200) resolve(xhr.response);
      else reject(new Error(`XHR failed: ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error("XHR error"));
    xhr.send();
  });
}

function readText(path) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("GET", path, true);
    xhr.onload = () => {
      if (xhr.status === 0 || xhr.status === 200) resolve(xhr.responseText);
      else reject(new Error(`XHR failed: ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error("XHR error"));
    xhr.send();
  });
}

// XHR HEAD request (check if file exists)
function headFile(path) {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("HEAD", path, true);
    xhr.onload = () => resolve(xhr.status === 0 || xhr.status === 200);
    xhr.onerror = () => resolve(false);
    xhr.send();
  });
}

// Combine multiple ArrayBuffers into one (weight shards) — reuse for whatever shard count the model has.
function concatArrayBuffers(buffers) {
  const total = buffers.reduce((sum, b) => sum + b.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const buf of buffers) {
    out.set(new Uint8Array(buf), offset);
    offset += buf.byteLength;
  }
  return out.buffer;
}

// Custom tf.io.IOHandler that loads model.json + weight shards via XHR instead of
// fetch() — fetch() does not work against file:// origins (the Android WebView asset
// path), which is why the rest of this file already used XHR for reading files.
function fileSystemIOHandler(baseDir) {
  return {
    load: async () => {
      const modelJson = JSON.parse(await readText(`${baseDir}/model.json`));
      const { weightsManifest, ...artifacts } = modelJson;
      const weightSpecs = [];
      const buffers = [];
      for (const group of weightsManifest) {
        weightSpecs.push(...group.weights);
        for (const path of group.paths) {
          buffers.push(await readFile(`${baseDir}/${path}`));
        }
      }
      // Spread every other top-level field through as-is (format, generatedBy,
      // convertedBy, and — critical for graph models like the YOLO export —
      // `signature`, which maps input/output tensor names. Dropping it silently
      // breaks predict() on graph models while layers models keep working,
      // since only graph models rely on it.
      return {
        ...artifacts,
        weightSpecs,
        weightData: concatArrayBuffers(buffers),
      };
    },
  };
}

let _modelPromise = null;
function getModel() {
  if (!_modelPromise) {
    _modelPromise = tf.loadLayersModel(fileSystemIOHandler(MODEL_DIR));
  }
  return _modelPromise;
}

let _yoloModelPromise = null;
function getYoloModel() {
  if (!_yoloModelPromise) {
    _yoloModelPromise = tf.loadGraphModel(fileSystemIOHandler(YOLO_MODEL_DIR));
  }
  return _yoloModelPromise;
}

// Draw imageElement onto a YOLO_IMG_SIZE square canvas, letterboxed (aspect-ratio
// preserved, padded with Ultralytics' default gray 114) — matches what
// ultralytics does internally before inference, so box coordinates line up.
function letterboxCanvas(imageElement, target = YOLO_IMG_SIZE) {
  const srcW = imageElement.naturalWidth || imageElement.width;
  const srcH = imageElement.naturalHeight || imageElement.height;
  const { scale, drawW, drawH, padX, padY } = letterboxParams(srcW, srcH, target);

  const canvas = document.createElement("canvas");
  canvas.width = target;
  canvas.height = target;
  const ctx = canvas.getContext("2d");
  // ponytail: phone photos are often 3000px+ wide, downscaled to 640 in one draw —
  // default canvas scaling is a cheap single-tap filter and blurs/aliases hard at that
  // ratio. "high" asks the browser for a properly filtered resize, closer to what
  // Ultralytics' own resize (cv2, box-filtered) produces server-side.
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "rgb(114,114,114)";
  ctx.fillRect(0, 0, target, target);
  ctx.drawImage(imageElement, padX, padY, drawW, drawH);

  return { canvas, scale, padX, padY, srcW, srcH };
}

// Shared by both the TF.js and ONNX YOLO tiers: both models are exported from
// the same yolov8_tbs.pt with NMS baked in, so both hand back the same raw
// [N,6] rows of [x1,y1,x2,y2,conf,cls] in YOLO_IMG_SIZE-letterboxed pixel
// space — only how those rows are obtained differs.
function rowsToDetections(rows, geom) {
  const detections = [];
  for (const row of rows) {
    const [x1, y1, x2, y2, conf, clsIdx] = row;
    if (conf < YOLO_CONF_THRESHOLD) continue;
    const label = YOLO_LABELS[Math.round(clsIdx)];
    if (!label) continue;
    const kelas_pred = ROBOFLOW_TO_INTERNAL[label] || "mentah";

    const bbox = mapBoxToOriginal(x1, y1, x2, y2, geom);
    if (bbox.x2 <= bbox.x1 || bbox.y2 <= bbox.y1) continue;

    detections.push({
      bbox,
      label,
      kelas_pred,
      kelas_en: KELAS_EN_MAP[kelas_pred],
      confidence: round1(conf * 100),
      all_scores: { [kelas_pred]: round4(conf) },
      rekomendasi: REKOMENDASI_MAP[kelas_pred],
      warna: WARNA_MAP[kelas_pred],
      bg_warna: BG_WARNA_MAP[kelas_pred],
      icon: ICON_MAP[kelas_pred],
    });
  }
  return nonMaxSuppress(detections, YOLO_NMS_IOU, YOLO_NMS_CONTAIN);
}

/**
 * Predict using the bundled YOLO TF.js detector — exported from the same
 * yolov8_tbs.pt the server runs, via `model.export(format="saved_model", nms=True)`
 * + tensorflowjs_converter. NMS is baked into the graph (nms=True), so the raw
 * output is already-filtered [N, 6] rows of [x1,y1,x2,y2,conf,cls] in
 * YOLO_IMG_SIZE-letterboxed pixel space — no client-side NMS needed.
 */
async function predictWithYOLO(imageElement) {
  const model = await getYoloModel();
  const { canvas, scale, padX, padY, srcW, srcH } = letterboxCanvas(imageElement);

  // The graph has NonMaxSuppression baked in (nms=True at export time), which is an
  // async op in TF.js — model.predict() is sync-only and throws for it. executeAsync()
  // is the API GraphModel provides specifically for graphs with dynamic/async ops.
  const input = tf.tidy(() => tf.browser.fromPixels(canvas).toFloat().div(255).expandDims(0));
  const rawOut = await model.executeAsync(input);
  input.dispose();

  const outputs = Array.isArray(rawOut) ? rawOut : [rawOut];
  const outputTensor = outputs[0];
  let rows = await outputTensor.array();
  outputs.forEach((t) => t.dispose());
  // Output may come back as [1,N,6] (batched) or [N,6] — normalize to [N,6].
  if (rows.length === 1 && Array.isArray(rows[0]) && Array.isArray(rows[0][0])) {
    rows = rows[0];
  }

  return rowsToDetections(rows, { scale, padX, padY, srcW, srcH });
}

let _onnxSessionPromise = null;
function getOnnxSession() {
  if (!_onnxSessionPromise) {
    // fetch() doesn't work under file://, same reason every other loader in this
    // file uses XHR — InferenceSession.create() also accepts a raw ArrayBuffer,
    // so we read the model that way instead of handing it a URL.
    _onnxSessionPromise = readFile("./ort/ort-wasm-simd-threaded.wasm").then(async (wasm) => {
      ort.env.wasm.wasmBinary = wasm;
      const buf = await readFile(ONNX_MODEL_PATH);
      return ort.InferenceSession.create(new Uint8Array(buf), { executionProviders: ["wasm"] });
    });
  }
  return _onnxSessionPromise;
}

// HWC uint8 RGBA (canvas ImageData) -> NCHW float32 RGB, /255 — the tensor layout
// onnxruntime-web (and the ultralytics ONNX export) expects.
function canvasToNCHWTensor(canvas) {
  const ctx = canvas.getContext("2d");
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixelCount = canvas.width * canvas.height;
  const chw = new Float32Array(pixelCount * 3);
  for (let i = 0; i < pixelCount; i++) {
    chw[i] = data[i * 4] / 255;
    chw[pixelCount + i] = data[i * 4 + 1] / 255;
    chw[2 * pixelCount + i] = data[i * 4 + 2] / 255;
  }
  return new ort.Tensor("float32", chw, [1, 3, canvas.height, canvas.width]);
}

/**
 * EXPERIMENTAL, highest-priority tier: same yolov8_tbs.pt exported to ONNX
 * instead of TF.js (`model.export(format="onnx", imgsz=640, nms=True)`, see
 * AGENTS.md), run via onnxruntime-web instead of TF.js. The point is
 * numerical precision closer to the server's real PyTorch inference — ONNX
 * Runtime's WASM backend runs full fp32 on CPU, sidestepping the fp16-texture
 * WebGL precision loss the TF.js tier has (see YOLO_CONF_THRESHOLD comment
 * above and the v2.9.9 changelog entry). Not verified on-device yet: if WASM
 * init fails for any reason on a given phone/WebView, predictOnDevice() below
 * catches it and falls straight through to predictWithYOLO() (TF.js) same as
 * always — this tier is additive, it changes nothing about the existing chain
 * when it's unavailable or errors out.
 */
async function predictWithONNX(imageElement) {
  const base = await runOnnx(imageElement);

  const W = imageElement.naturalWidth || imageElement.width;
  const H = imageElement.naturalHeight || imageElement.height;
  const crop = document.createElement("canvas");
  crop.width = Math.round(W * TILE);
  crop.height = Math.round(H * TILE);
  const extras = [];
  for (const origin of TILE_ORIGINS) {
    crop.getContext("2d").drawImage(imageElement, origin[0] * W, origin[1] * H, crop.width, crop.height, 0, 0, crop.width, crop.height);
    for (const det of await runOnnx(crop)) extras.push({ ...det, bbox: tileBoxToFull(det.bbox, origin) });
  }
  return addTileExtras(base, extras);
}

// one pass of the model over an image or canvas
async function runOnnx(imageElement) {
  const session = await getOnnxSession();
  const { canvas, scale, padX, padY, srcW, srcH } = letterboxCanvas(imageElement);
  const input = canvasToNCHWTensor(canvas);

  const feeds = { [session.inputNames[0]]: input };
  const results = await session.run(feeds);
  const outputTensor = results[session.outputNames[0]];

  // ORT tensors come back flat ([N*6]) with .dims telling us N — reshape into rows.
  const [, n, cols] = outputTensor.dims.length === 3 ? outputTensor.dims : [1, outputTensor.dims[0], outputTensor.dims[1]];
  const flat = outputTensor.data;
  const rows = [];
  for (let i = 0; i < n; i++) {
    rows.push(Array.from(flat.slice(i * cols, i * cols + cols)));
  }

  return rowsToDetections(rows, { scale, padX, padY, srcW, srcH });
}


/**
 * Predict using the bundled TF.js classifier (MobileNetV2, same weights as the
 * backend's Keras/TFLite fallback). Preprocessing mirrors
 * backend/model_handler.py's TBSClassifier.preprocess(): plain resize to 224x224
 * (no letterbox/crop) + divide by 255. Returns a single classification wrapped
 * as a full-frame "detection" so HasilDeteksi.jsx can render it the same way.
 */
async function predictWithTFJS(imageElement) {
  const model = await getModel();
  const scoresTensor = tf.tidy(() => {
    const img = tf.browser.fromPixels(imageElement).toFloat();
    const resized = tf.image.resizeBilinear(img, [IMG_SIZE, IMG_SIZE]);
    const input = resized.div(255).expandDims(0);
    return model.predict(input);
  });
  const scores = await scoresTensor.data();
  scoresTensor.dispose();

  const predIdx = scores.indexOf(Math.max(...scores));
  const kelas_pred = CLASS_LABELS[predIdx];
  const confidence = round1(scores[predIdx] * 100);
  const all_scores = {};
  CLASS_LABELS.forEach((label, i) => {
    all_scores[label] = round4(scores[i]);
  });

  if (confidence < CONF_THRESHOLD) return [];

  return [
    {
      bbox: { x1: 0, y1: 0, x2: 1, y2: 1 },
      kelas_pred,
      kelas_en: KELAS_EN_MAP[kelas_pred],
      confidence,
      all_scores,
      rekomendasi: REKOMENDASI_MAP[kelas_pred],
      warna: WARNA_MAP[kelas_pred],
      bg_warna: BG_WARNA_MAP[kelas_pred],
      icon: ICON_MAP[kelas_pred],
    },
  ];
}

function round1(n) {
  return Math.round(n * 10) / 10;
}
function round4(n) {
  return Math.round(n * 10000) / 10000;
}

/**
 * Main on-device prediction function.
 * Priority: ONNX YOLO detector (experimental, higher precision) -> TF.js YOLO
 * detector (multi-box, matches server) -> single-label classifier.
 * Never returns a made-up result.
 * Returns { detections: [...], detection_count: N, image_width, image_height }
 */
export async function predictOnDevice(imageElement) {
  const imgW = imageElement.naturalWidth || imageElement.width || 0;
  const imgH = imageElement.naturalHeight || imageElement.height || 0;
  const wrap = (detections) => ({
    detections,
    detection_count: detections.length,
    image_width: imgW,
    image_height: imgH,
  });

  let detectorRan = false; // a detector looked at the photo and found nothing
  if (await headFile(ONNX_MODEL_PATH)) {
    try {
      const onnxDetections = await predictWithONNX(imageElement);
      if (onnxDetections.length > 0) return wrap(onnxDetections);
      detectorRan = true;
    } catch (e) {
      console.warn("ONNX predict failed, trying TF.js YOLO:", e);
    }
  }

  if (await headFile(`${YOLO_MODEL_DIR}/model.json`)) {
    try {
      const yoloDetections = await predictWithYOLO(imageElement);
      // Mirrors backend/model_handler.py: YOLO loading fine but finding zero boxes
      // isn't final, fall through to the classifier tier too instead of giving up —
      // this was missing here, so a hard/marginal photo where YOLO found nothing
      // always showed "no detection" even when the classifier (or the server) could.
      if (yoloDetections.length > 0) return wrap(yoloDetections);
      detectorRan = true;
    } catch (e) {
      console.warn("YOLO TF.js predict failed, trying classifier:", e);
    }
  }

  try {
    return wrap(await predictWithTFJS(imageElement));
  } catch (e) {
    console.warn("Classifier TF.js predict failed:", e);
    // Never invent a result: "nothing found" if a detector ran, else a real error.
    if (detectorRan) return wrap([]);
    throw new Error("Model AI di HP gagal dimuat");
  }
}

export async function loadModel() {
  return getModel();
}

export async function isOnDeviceReady() {
  try {
    const [onnx, yolo, classifier] = await Promise.all([
      headFile(ONNX_MODEL_PATH),
      headFile(`${YOLO_MODEL_DIR}/model.json`),
      headFile(`${MODEL_DIR}/model.json`),
    ]);
    return onnx || yolo || classifier;
  } catch {
    return false;
  }
}

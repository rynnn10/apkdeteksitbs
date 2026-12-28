"""
YOLOv8 Training for TBS Object Detection — Google Colab
========================================================
Copy each CELL block into a Colab cell and run sequentially.

Output: hasil_tbs.zip (yolov8_tbs.pt, ONNX, labels.txt)
Place best.pt in backend/model_output/yolov8_tbs.pt

Updated: Kamis, 16-07-2026 18:00 WIB | Fixed CELL 3's train_dir/val_dir: a naive
os.path.join of data.yaml's relative paths silently pointed val_dir at an empty
folder (Roboflow's "../valid/images" convention needs Ultralytics' own fallback
logic to resolve correctly) -- now uses check_det_dataset() instead, the same
function Ultralytics calls internally. CELL 3.5 also now fails loudly instead
of reporting "0% leakage" when it finds 0 validation images.
CELL 3 now also adds negative/background
images (auto-downloaded from Roboflow + optional own-photo upload) and loops
over EXTRA_DATASETS to merge in more labeled TBS data with automatic
class-name remapping -- add a (workspace, project) pair to that list any time
you find another useful dataset, no other code changes needed. Each merge is
wrapped in try/except so one bad/renamed project doesn't crash the whole
cell. get_latest_version() picks each Roboflow project's newest version
automatically instead of guessing a hardcoded version number. CELL 4 always
trains from scratch and saves to Google Drive (resumable).
Note: this file isn't shipped in the app — it doesn't carry the app's own
version number (see backend/main.py APP_VERSION for that).
"""

# ============================================================
# CELL 1: Install dependencies
# ============================================================
!pip install ultralytics roboflow -q

# Same notebook runs on Colab and on Kaggle. Kaggle only saves /kaggle/working,
# so datasets go to a temp folder and only the results are kept.
import os
KAGGLE = os.path.exists("/kaggle/working")
BASE = "/kaggle/temp" if KAGGLE else "/content"
os.makedirs(BASE, exist_ok=True)
os.chdir(BASE)

# ============================================================
# CELL 2: Download dataset from Roboflow
# (Get free API key: https://universe.roboflow.com — sign up → API keys)
# ============================================================
from roboflow import Roboflow

API_KEY = ""  # <-- PASTE YOUR ROBOFLOW API KEY HERE
if not API_KEY and KAGGLE:
    # Kaggle: Add-ons > Secrets > ROBOFLOW_API_KEY (works with "Save & Run All")
    from kaggle_secrets import UserSecretsClient
    API_KEY = UserSecretsClient().get_secret("ROBOFLOW_API_KEY")
if not API_KEY:
    API_KEY = input("Paste Roboflow API key: ")

rf = Roboflow(api_key=API_KEY)
project = rf.workspace("achmad-fahri-x6r0k").project("oil-palm-fruit-ripeness-7r3zr")
dataset = project.version(1).download("yolov8")

# ============================================================
# CELL 3: Inspect dataset structure + add negative/background images
# (Optional part below fixes false-positive boxes on background — grass,
# dirt, leaves — by teaching the model what is NOT a TBS. A negative example
# = an image with NO label file (or an empty one); Ultralytics treats that
# as "zero objects here". Skip straight to CELL 4 if you don't need this.)
# ============================================================
import os, yaml
from ultralytics.data.utils import check_det_dataset

data_yaml = os.path.join(dataset.location, "data.yaml")
data_dir = os.path.dirname(data_yaml)

with open(data_yaml) as f:
    cfg = yaml.safe_load(f)

# ponytail: don't hand-roll path resolution -- Roboflow's data.yaml uses "../train/images"
# style relative paths, and Ultralytics has a fallback (retry without "../" if that doesn't
# exist) that a naive os.path.join+normpath doesn't replicate. check_det_dataset() is the
# exact function Ultralytics itself calls before train()/val(), so these paths are
# guaranteed to match what actually gets scanned -- a naive join here silently pointed
# val_dir at an empty folder before (CELL 3.5 read 0 validation images and wrongly
# reported "no leakage" as a result).
resolved = check_det_dataset(data_yaml)
train_dir = resolved["train"]
val_dir = resolved["val"]

print("Classes:", cfg["names"])
print("Train path:", train_dir)
print("Val path:", val_dir)

# --- Negative/background images (optional) ---
import glob, shutil

extra_images_dir = os.path.join(train_dir, "images")
extra_labels_dir = os.path.join(train_dir, "labels")
os.makedirs(extra_images_dir, exist_ok=True)
os.makedirs(extra_labels_dir, exist_ok=True)


def get_latest_version(project):
    """Auto-pick a project's newest version instead of guessing a version
    number -- version(1) isn't a safe default, "1" doesn't always exist."""
    versions = project.versions()
    if not versions:
        raise RuntimeError(f"No versions found for project '{project.name}' — check its Universe page.")
    return max(versions, key=lambda v: v.version)


def add_negatives(image_paths, prefix):
    """Copy each image in as a negative example (empty label file)."""
    for src in image_paths:
        fname = f"{prefix}_{os.path.basename(src)}"
        shutil.copy(src, os.path.join(extra_images_dir, fname))
        label_path = os.path.join(extra_labels_dir, os.path.splitext(fname)[0] + ".txt")
        open(label_path, "w").close()  # empty file = "no objects" for Ultralytics
    print(f"Added {len(image_paths)} negative images (prefix '{prefix}')")


import re


def normalize_class_name(name):
    """"TBS Mentah" / "Buah Mentah" / "mentah" -> "mentah", so class names from a
    different dataset can be matched against our own even if the exact wording
    differs slightly."""
    name = re.sub(r"[_\-\s]+", " ", name.lower()).strip()
    name = re.sub(r"^(tbs|buah) ", "", name)
    return CLASS_ALIASES.get(name, name)


CLASS_ALIASES = {
    "unripe": "mentah", "underripe": "kurang masak", "under ripe": "kurang masak",
    "ripe": "masak", "overripe": "terlalu masak", "over ripe": "terlalu masak",
    "empty bunch": "janjang kosong", "matang": "masak",
    "kurang matang": "kurang masak", "terlalu matang": "terlalu masak",
    "busuk": "abnormal", "rotten": "abnormal",
}


def build_class_index_map(source_names, target_names):
    """Map another dataset's class indices -> our own (cfg['names']) by matching
    normalized names. Classes with no match (e.g. an extra "bunga" class we
    don't have) map to None -- merge_positive_dataset() drops those boxes
    rather than guessing wrong."""
    target_by_norm = {normalize_class_name(n): i for i, n in enumerate(target_names)}
    return {
        src_idx: target_by_norm.get(normalize_class_name(src_name))
        for src_idx, src_name in enumerate(source_names)
    }


def merge_positive_dataset(dataset_location, class_map, prefix):
    """Copy images from another YOLO-format dataset into train_dir, remapping
    each label line's class index via class_map. Boxes for unmapped classes
    are dropped; if that leaves an image with zero boxes, the image is
    skipped entirely (not added as a negative -- it likely still has objects
    we just don't have a mapping for, so we don't know what it actually is)."""
    added, skipped = 0, 0
    for img_dir in glob.glob(os.path.join(dataset_location, "*", "images")):
        lbl_dir = img_dir.replace("images", "labels")
        for img_path in glob.glob(os.path.join(img_dir, "*.*")):
            base = os.path.splitext(os.path.basename(img_path))[0]
            lbl_path = os.path.join(lbl_dir, base + ".txt")
            if not os.path.exists(lbl_path):
                continue
            new_lines = []
            with open(lbl_path) as f:
                for line in f:
                    parts = line.split()
                    if not parts:
                        continue
                    tgt_idx = class_map.get(int(parts[0]))
                    if tgt_idx is None:
                        continue
                    new_lines.append(" ".join([str(tgt_idx)] + parts[1:]))
            if not new_lines:
                skipped += 1
                continue
            fname = f"{prefix}_{os.path.basename(img_path)}"
            shutil.copy(img_path, os.path.join(extra_images_dir, fname))
            with open(os.path.join(extra_labels_dir, f"{prefix}_{base}.txt"), "w") as f:
                f.write("\n".join(new_lines) + "\n")
            added += 1
    print(f"Merged {added} images from '{prefix}' ({skipped} skipped, no recognized classes)")


# 1) Auto-download a public background-image dataset from Roboflow.
# Reuses the same `rf` login from CELL 2 — run CELL 2 first.
# Source: https://universe.roboflow.com/ravindtumber1-gmail-com/background-images
bg_project = rf.workspace("ravindtumber1-gmail-com").project("background-images")
bg_dataset = get_latest_version(bg_project).download("yolov8")

bg_images = (
    glob.glob(os.path.join(bg_dataset.location, "**", "*.jpg"), recursive=True)
    + glob.glob(os.path.join(bg_dataset.location, "**", "*.png"), recursive=True)
)
add_negatives(bg_images, prefix="bg")

# 3) Auto-download and merge more labeled TBS datasets (more real examples,
# not just negatives). Class names differ slightly between datasets ("masak"
# vs "TBS masak"), so build_class_index_map() matches them by normalized name
# and remaps every label file's class index to match OUR class list (cfg["names"]
# from CELL 2) before copying in -- this keeps labels.txt and the frontend's
# YOLO_LABELS untouched. Add more (workspace, project) pairs here any time you
# find another useful dataset -- no other code changes needed.
EXTRA_DATASETS = [
    # 8.3k images, classes close to ours already. Confirmed working 2026-07-16:
    # merged 14,099 images.
    ("tugas-akhir-pybma", "palm-ripeness-detection"),
    # Indonesian-named project. Confirmed working 2026-07-16: merged 9,976 images.
    ("tbs-hwiqz", "kelapa-sawit"),
    # English class names (incl. Empty Bunch / Abnormal), mapped by CLASS_ALIASES.
    ("fine-tuning", "palm-oil-fruit-detection-v2"),
    # ("hkl", "palm-fruit-fyp1"),  # tried 2026-07-16: owner never published a
    # downloadable version on Roboflow ("No versions found") -- skip.
]

for workspace, project_slug in EXTRA_DATASETS:
    print(f"\n--- Merging {workspace}/{project_slug} ---")
    try:
        extra_project = rf.workspace(workspace).project(project_slug)
        extra_dataset = get_latest_version(extra_project).download("yolov8")
    except Exception as e:
        print(f"⚠ Skipped {workspace}/{project_slug}: {e}")
        continue

    with open(os.path.join(extra_dataset.location, "data.yaml")) as f:
        extra_cfg = yaml.safe_load(f)
    print("This dataset's classes:", extra_cfg["names"])

    extra_class_map = build_class_index_map(extra_cfg["names"], cfg["names"])
    unmapped = [n for i, n in enumerate(extra_cfg["names"]) if extra_class_map[i] is None]
    if unmapped:
        print(f"⚠ No match for these classes, their boxes will be dropped: {unmapped}")

    merge_positive_dataset(extra_dataset.location, extra_class_map, prefix=project_slug)

# ============================================================
# CELL 3.2: Zenodo 11114885 outdoor FFB photos (CC BY 4.0, MunirahRosbi)
# Class folders only, one bunch per photo: the box comes from the current model
# (largest detection), the class from the folder. "Damaged" is skipped.
# ============================================================
import subprocess, urllib.request, json, collections, cv2
from PIL import Image
from ultralytics import YOLO

meta = json.load(urllib.request.urlopen("https://zenodo.org/api/records/11114885"))
for f in meta["files"]:
    name = f"{BASE}/" + os.path.basename(f["key"])
    subprocess.run(["wget", "-q", "-O", name, f["links"]["self"]], check=True)
    subprocess.run(["unzip", "-q", "-o", name, "-d", f"{BASE}/zen"], check=True)

urllib.request.urlretrieve("https://raw.githubusercontent.com/rynnn10/apkdeteksitbs/main/backend/model_output/yolov8_tbs.pt", f"{BASE}/lama.pt")
boxer = YOLO(f"{BASE}/lama.pt")
ZEN = {"ripe": "TBS masak", "overripe": "Terlalu masak", "unripe": "TBS mentah", "empty": "Janjang kosong"}
# Owner's judgement (2026-12-28) on the 15 ripe/overripe photos the model disputed
OWNER = {**dict.fromkeys([138, 249, 116, 245, 50, 243, 149, 127], "TBS masak"),
         **dict.fromkeys([184, 265, 267, 266, 155, 161, 124], "Terlalu masak")}
photos = sorted(q for q in glob.glob(f"{BASE}/zen/**/*", recursive=True) if q.lower().endswith(".jpg"))
added = collections.Counter()
for n, p in enumerate(photos):
    kelas = os.path.basename(os.path.dirname(p)).replace("Train", "").replace("Test", "").lower()
    if kelas not in ZEN:
        continue
    im = Image.fromarray(cv2.imread(p)[:, :, ::-1].copy())  # PIL chokes on these photos' EXIF
    im.thumbnail((1280, 1280))
    r = boxer.predict(im, conf=0.05, agnostic_nms=True, verbose=False)[0]
    if not len(r.boxes):
        continue
    i = max(range(len(r.boxes)), key=lambda j: float(r.boxes.xywhn[j][2] * r.boxes.xywhn[j][3]))
    x, y, w, h = r.boxes.xywhn[i].tolist()
    label = OWNER.get(n, ZEN[kelas])
    base = f"zen_{n:04d}_{kelas}"
    im.save(os.path.join(extra_images_dir, base + ".jpg"), quality=92)
    with open(os.path.join(extra_labels_dir, base + ".txt"), "w") as out:
        out.write(f"{cfg['names'].index(label)} {x:.6f} {y:.6f} {w:.6f} {h:.6f}\n")
    added[label] += 1
print("Zenodo added:", dict(added))

# ============================================================
# CELL 3.5 (recommended, run this before CELL 4): Check train/val data leakage
# A near-perfect mAP (0.99+) right after merging in outside datasets is a red
# flag, not a win -- it usually means some of the "new" training images are
# actually near-duplicates of images already sitting in the validation set
# (common when multiple academic datasets in the same niche draw from
# overlapping source photos). If the model trained on what it's later
# "tested" on, the score is meaningless -- it memorized the answers.
# This compares every val image against every train image using a perceptual
# hash (catches re-compressed/re-cropped duplicates, not just identical
# files) and reports the overlap. Safe to run anytime train_dir/val_dir still
# exist in this session (no GPU needed, a few minutes for ~30k images).
# ============================================================
!pip install imagehash -q
import imagehash
import numpy as np
from PIL import Image

def hash_images(folder):
    paths, bits = [], []
    for path in glob.glob(os.path.join(folder, "**", "*.*"), recursive=True):
        try:
            bits.append(imagehash.phash(Image.open(path)).hash.flatten())
            paths.append(path)
        except Exception:
            pass  # label .txt / broken file
    return paths, np.array(bits, dtype=bool)

def find_leaks(train_bits, val_bits, max_diff=4):
    """Indices of train images within max_diff bits of ANY val image."""
    leaked = np.zeros(len(train_bits), dtype=bool)
    for v in val_bits:
        leaked |= (train_bits != v).sum(axis=1) <= max_diff
    return np.flatnonzero(leaked)

print(f"Hashing validation images from {val_dir} ...")
_, val_bits = hash_images(val_dir)
if not len(val_bits):
    raise RuntimeError(f"Found 0 images in val_dir ({val_dir}) -- nothing was checked.")
print("Hashing training images (this is the slow part)...")
train_paths, train_bits = hash_images(train_dir)

leaked = find_leaks(train_bits, val_bits)
print(f"Val images: {len(val_bits)} | Train images: {len(train_paths)}")
for i in leaked:
    img = train_paths[i]
    head, tail = img.rsplit(os.sep + "images" + os.sep, 1)
    label = os.path.join(head, "labels", os.path.splitext(tail)[0] + ".txt")
    for p in (img, label):
        if os.path.exists(p):
            os.remove(p)
print(f"Removed {len(leaked)} leaking images from training data.")

# ============================================================
# CELL 4: Train YOLOv8s (small) from scratch
# Bigger than the old nano model: better on look-alike classes, ~3x slower on the
# phone. Progress is saved to Google Drive; if Colab disconnects, run cells 1-4
# again and it resumes. For a brand-new run, delete the Drive folder first.
# ============================================================
import os
import torch
from ultralytics import YOLO

assert torch.cuda.is_available(), "No GPU: Runtime > Change runtime type > T4 GPU, then re-run from CELL 1"
if KAGGLE:
    OUT = "/kaggle/working/tbs_train"
else:
    from google.colab import drive
    drive.mount("/content/drive")
    OUT = "/content/drive/MyDrive/tbs_train"
RUN = f"{OUT}/besar"
last = f"{RUN}/weights/last.pt"

if os.path.exists(last):
    YOLO(last).train(resume=True)
else:
    YOLO("yolov8s.pt").train(
        data=data_yaml, epochs=60, patience=10, imgsz=640, batch=16, device=0,
        project=OUT, name="besar", exist_ok=True,
        # Kaggle ends a session after about 9-12 h: fit the epochs into 7 h so
        # evaluation and export still run.
        **({"time": 7} if KAGGLE else {}),
    )

# ============================================================
# CELL 5: Evaluate, old model vs new on the same validation photos
# ============================================================
for label, path in (("LAMA", f"{BASE}/lama.pt"), ("BARU", f"{RUN}/weights/best.pt")):
    metrics = YOLO(path).val(data=data_yaml, verbose=False)
    print(f"{label}: mAP50 {metrics.box.map50:.3f}  mAP50-95 {metrics.box.map:.3f}")
    print(dict(zip(cfg["names"], (round(float(v), 3) for v in metrics.box.maps))))

# ============================================================
# CELL 6: Export for the app (server .pt and ONNX) and download one zip
# ============================================================
import shutil
os.makedirs(f"{BASE}/hasil", exist_ok=True)
shutil.copy(f"{RUN}/weights/best.pt", f"{BASE}/hasil/yolov8_tbs.pt")
os.chdir(f"{BASE}/hasil")
YOLO("yolov8_tbs.pt").export(format="onnx", imgsz=640, nms=True)
with open("labels.txt", "w") as f:
    f.write("".join(n + "\n" for n in cfg["names"]))
ZIP = "/kaggle/working/hasil_tbs.zip" if KAGGLE else "/content/hasil_tbs.zip"
shutil.make_archive(ZIP[:-4], "zip", ".")
os.chdir(BASE)
if not KAGGLE:  # on Kaggle: download hasil_tbs.zip from the Output tab
    from google.colab import files
    files.download(ZIP)

/* Updated: Sabtu, 18-07-2026 09:30 WIB | v2.9.1 | Replace emoji icons with lucide-react */
import { Info, TreePalm, Code2, User, BookOpen } from "lucide-react";
import riwayat from "../riwayat.txt?raw"; // the same file rilis.ps1 attaches to each release

export default function TentangAplikasi({ onClose }) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <h3 style={{ marginBottom: 12, display: "flex", alignItems: "center", gap: 8 }}>
          <Info size={20} /> Tentang Aplikasi
        </h3>

        <section style={{ marginBottom: 16 }}>
          <h4 style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <TreePalm size={16} /> Cara Kerja
          </h4>
          <p style={{ fontSize: "0.9rem", lineHeight: 1.6 }}>
            Ambil atau upload foto TBS (Tandan Buah Segar) kelapa sawit, lalu
            AI akan menebak tingkat kematangannya (mentah, kurang matang,
            matang, terlalu matang, atau abnormal/kosong) beserta rekomendasi.
            Ada 3 cara deteksi: <strong>Server</strong> (AI jalan di laptop/cloud,
            paling akurat, butuh internet/WiFi), <strong>On-Device</strong>
            (AI jalan langsung di HP, tetap bisa dipakai tanpa internet), dan{" "}
            <strong>Offline</strong> (kalau tidak ada AI sama sekali).
          </p>
        </section>

        <section style={{ marginBottom: 16 }}>
          <h4 style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Code2 size={16} /> Komponen &amp; Bahasa Pemrograman
          </h4>
          <ul style={{ fontSize: "0.9rem", lineHeight: 1.6, paddingLeft: 18 }}>
            <li><strong>Aplikasi Android:</strong> Kotlin + Jetpack Compose (WebView)</li>
            <li><strong>Tampilan (Frontend):</strong> React + Vite (JavaScript)</li>
            <li><strong>Server (Backend):</strong> Python + FastAPI</li>
            <li><strong>Model AI:</strong> YOLOv8 (Ultralytics), dijalankan di server via PyTorch atau di HP via TensorFlow.js</li>
            <li><strong>Database:</strong> SQLite</li>
          </ul>
        </section>

        <section style={{ marginBottom: 16 }}>
          <h4 style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <User size={16} /> Pembuat
          </h4>
          <p style={{ fontSize: "0.9rem", lineHeight: 1.6 }}>RIYAN 2026</p>
        </section>

        <section style={{ marginBottom: 4 }}>
          <h4 style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <BookOpen size={16} /> Panduan Training &amp; Convert Model (Offline)
          </h4>
          <p style={{ fontSize: "0.9rem", lineHeight: 1.6 }}>
            Untuk melatih ulang atau memperbarui model AI supaya bisa jalan
            offline di HP (mode On-Device):
          </p>
          <ol style={{ fontSize: "0.9rem", lineHeight: 1.6, paddingLeft: 18 }}>
            <li>Buka <code>train_yolov8_colab.py</code> di Google Colab, jalankan cell satu-satu (dari kumpulkan dataset sampai training selesai).</li>
            <li>Unduh hasil model <code>best.pt</code> dari Colab.</li>
            <li>Di cell "TF.js Export", upload <code>best.pt</code> tadi, jalankan sampai selesai, lalu unduh <code>yolov8_tbs_web.zip</code>.</li>
            <li>Ekstrak isi zip ke folder <code>frontend/public/model_tfjs_yolo/</code> di project ini (timpa yang lama).</li>
            <li>Build ulang aplikasi (<code>.\run.ps1</code>) supaya model baru ikut terpasang di dalam APK — setelah itu mode On-Device bisa dipakai tanpa internet sama sekali.</li>
          </ol>
          <p style={{ fontSize: "0.85rem", color: "#6b7280", marginTop: 6 }}>
            Detail lengkap ada di file <code>AGENTS.md</code> dan{" "}
            <code>CLAUDE.md</code> di dalam project.
          </p>
        </section>

        <section style={{ marginTop: 16 }}>
          <h4>Riwayat Versi</h4>
          <p style={{ fontSize: "0.85rem", lineHeight: 1.6, whiteSpace: "pre-line" }}>
            {riwayat.replace(/^## /gm, "v")}
          </p>
        </section>

        <button
          className="btn btn-outline"
          onClick={onClose}
          style={{ width: "100%", marginTop: 8 }}
        >
          Tutup
        </button>
      </div>
    </div>
  );
}

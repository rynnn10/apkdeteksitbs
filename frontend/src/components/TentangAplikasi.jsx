/* Settings popup + update history popup */
import { useState } from "react";
import { Settings, History, ArrowLeft } from "lucide-react";
import riwayat from "../riwayat.txt?raw"; // the same file rilis.ps1 attaches to each release

// "## 2.10.0 (date)\n- change" per version; newest first
const VERSIONS = riwayat
  .split(/^## /m)
  .filter((block) => block.trim())
  .map((block) => {
    const [head, ...lines] = block.trim().split(/\r?\n/);
    return { head, changes: lines.map((l) => l.replace(/^- /, "")).filter(Boolean) };
  });

export default function TentangAplikasi({ onClose }) {
  const [showHistory, setShowHistory] = useState(false);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        {showHistory ? (
          <>
            <h3 className="modal-title">
              <History size={20} /> Riwayat Update
            </h3>
            {VERSIONS.map((v) => (
              <div className="settings-item" key={v.head}>
                <strong>v{v.head}</strong>
                <ul>
                  {v.changes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
            ))}
            <button className="btn btn-outline" onClick={() => setShowHistory(false)}>
              <ArrowLeft size={16} /> Kembali
            </button>
          </>
        ) : (
          <>
            <h3 className="modal-title">
              <Settings size={20} /> Pengaturan
            </h3>
            <p className="settings-version">Versi terpasang: v{VERSIONS[0].head.split(" ")[0]}</p>

            <button className="btn btn-outline" onClick={() => setShowHistory(true)}>
              <History size={16} /> Riwayat Update
            </button>

            <details className="settings-item">
              <summary>Cara Kerja</summary>
              <p>
                Ambil atau pilih foto tandan sawit, lalu AI menebak tingkat
                kematangannya (mentah, kurang matang, matang, terlalu matang,
                atau busuk) beserta saran. <strong>Server</strong>: AI di
                laptop/cloud, paling teliti. <strong>On-Device</strong>: AI di
                HP, bisa tanpa internet. <strong>Offline</strong>: tidak ada AI
                yang bisa dipakai.
              </p>
            </details>

            <details className="settings-item">
              <summary>Komponen Aplikasi</summary>
              <ul>
                <li>Android: Kotlin (WebView)</li>
                <li>Tampilan: React + Vite</li>
                <li>Server: Python + FastAPI, SQLite</li>
                <li>AI: YOLOv8 (server: PyTorch, HP: ONNX Runtime)</li>
              </ul>
            </details>

            <details className="settings-item">
              <summary>Panduan Latih Ulang AI</summary>
              <ol>
                <li>Unggah <code>train_tbs_colab.ipynb</code> ke Google Colab (GPU T4).</li>
                <li>Jalankan kotak satu per satu sampai terunduh <code>hasil_tbs.zip</code>.</li>
                <li>Salin <code>best.onnx</code> ke <code>frontend/public/model_onnx_yolo/</code> dan model server ke <code>backend/model_output/</code>.</li>
                <li>Naikkan versi, lalu jalankan <code>rilis.ps1</code>.</li>
              </ol>
            </details>

            <p className="settings-version">RIYAN 2026</p>

            <button className="btn btn-outline" onClick={onClose}>
              Tutup
            </button>
          </>
        )}
      </div>
    </div>
  );
}

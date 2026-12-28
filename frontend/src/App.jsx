/* Updated: Senin, 20-07-2026 11:30 WIB | v2.9.10 | Add experimental ONNX Runtime Web tier for closer-to-server on-device precision */
import React, { useState } from "react";
import { Settings, Camera, History, LayoutDashboard, TreePalm } from "lucide-react";
import DeteksiBaru from "./components/DeteksiBaru";
import HasilDeteksi from "./components/HasilDeteksi";
import Riwayat from "./components/Riwayat";
import Dashboard from "./components/Dashboard";
import TentangAplikasi from "./components/TentangAplikasi";

const TABS = ["deteksi", "riwayat", "dashboard"];

export default function App() {
  const [activeTab, setActiveTab] = useState("deteksi");
  const [hasil, setHasil] = useState(null);
  const [gambarPreview, setGambarPreview] = useState(null);
  const [showAbout, setShowAbout] = useState(false);

  const handleHasil = (data, imageUrl) => {
    setHasil(data);
    setGambarPreview(imageUrl);
    setActiveTab("hasil");
  };

  return (
    <div className="app">
      {/* Header */}
      <header className="header">
        <div className="header-spacer" aria-hidden="true" />
        <div className="header-title">
          <h1>
            <TreePalm size={22} style={{ verticalAlign: "-4px", marginRight: 6 }} />
            TBS Deteksi
          </h1>
          <p className="subtitle">
            Deteksi Kematangan Tandan Buah Segar Kelapa Sawit
          </p>
        </div>
        <button
          className="icon-btn"
          onClick={() => setShowAbout(true)}
          title="Pengaturan"
        >
          <Settings size={18} />
        </button>
      </header>

      {showAbout && <TentangAplikasi onClose={() => setShowAbout(false)} />}

      {/* Navigation Tabs (sembunyikan 'hasil' dari tabs; muncul otomatis saat deteksi) */}
      {activeTab !== "hasil" && (
        <nav className="tab-nav">
          <button
            className={`tab-btn ${activeTab === "deteksi" ? "active" : ""}`}
            onClick={() => setActiveTab("deteksi")}
          >
            <Camera size={16} style={{ verticalAlign: "-3px", marginRight: 5 }} />
            Deteksi Baru
          </button>
          <button
            className={`tab-btn ${activeTab === "riwayat" ? "active" : ""}`}
            onClick={() => setActiveTab("riwayat")}
          >
            <History size={16} style={{ verticalAlign: "-3px", marginRight: 5 }} />
            Riwayat
          </button>
          <button
            className={`tab-btn ${activeTab === "dashboard" ? "active" : ""}`}
            onClick={() => setActiveTab("dashboard")}
          >
            <LayoutDashboard size={16} style={{ verticalAlign: "-3px", marginRight: 5 }} />
            Dashboard
          </button>
        </nav>
      )}

      {/* Content */}
      <main className="main-content">
        {activeTab === "deteksi" && <DeteksiBaru onHasil={handleHasil} />}
        {activeTab === "hasil" && (
          <HasilDeteksi
            hasil={hasil}
            gambarPreview={gambarPreview}
            onBack={() => setActiveTab("deteksi")}
          />
        )}
        {activeTab === "riwayat" && <Riwayat />}
        {activeTab === "dashboard" && <Dashboard />}
      </main>

      {/* Footer */}
      <footer className="footer">
        <p>TBS Deteksi v2.10.0 — Senin, 28-12-2026</p>
      </footer>
    </div>
  );
}

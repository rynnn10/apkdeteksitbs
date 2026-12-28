/* Updated: Kamis, 16-07-2026 13:00 WIB | v2.6.9 | Skip the /api/history fetch entirely when there's no server reachable — no more "file:// not supported" console error */
import React, { useState, useEffect } from "react";
import { History, Inbox, RefreshCw } from "lucide-react";
import { getApiBase, canReachServer } from "../lib/apiBase";

const WARNA_MAP = {
  mentah: { bg: "#FEE2E2", text: "#DC2626" },
  kurang_matang: { bg: "#FEF3C7", text: "#D97706" },
  matang: { bg: "#DCFCE7", text: "#16A34A" },
  terlalu_matang: { bg: "#FFEDD5", text: "#EA580C" },
  busuk: { bg: "#F3E8FF", text: "#6B21A8" },
};

const LOCAL_HISTORY_KEY = "local_detection_history_v1";

function loadLocalHistory() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_HISTORY_KEY) || "[]");
  } catch {
    return [];
  }
}

export default function Riwayat() {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchHistory();
  }, []);

  const fetchHistory = async () => {
    if (!canReachServer()) {
      setHistory(loadLocalHistory());
      setLoading(false);
      return;
    }
    try {
      const res = await fetch(`${getApiBase()}/api/history?limit=50`);
      const data = await res.json();
      const local = loadLocalHistory();
      const combined = [...data, ...local].sort((a, b) =>
        (b.timestamp || "").localeCompare(a.timestamp || ""),
      );
      setHistory(combined);
    } catch (e) {
      console.error("Gagal fetch history:", e);
      setHistory(loadLocalHistory());
    } finally {
      setLoading(false);
    }
  };

  const formatDate = (isoStr) => {
    try {
      const d = new Date(isoStr);
      return d.toLocaleString("id-ID", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return isoStr;
    }
  };

  if (loading) return <div className="spinner" />;

  if (history.length === 0) {
    return (
      <div className="empty-state">
        <Inbox size={48} className="empty-icon" />
        <p>Belum ada riwayat deteksi.</p>
        <p style={{ fontSize: "0.8rem" }}>
          Lakukan deteksi untuk melihat hasil di sini.
        </p>
      </div>
    );
  }

  return (
    <div>
      <h3 className="card-title">
        <History size={18} style={{ verticalAlign: "-3px", marginRight: 6 }} />
        Riwayat Deteksi ({history.length})
      </h3>
      <div className="history-list">
        {history.map((item) => {
          const w = WARNA_MAP[item.kelas] || { bg: "#f3f4f6", text: "#374151" };
          return (
            <div className="history-item" key={item.id}>
              {(item.image_data || item.image_path) && (
                <img
                  src={
                    item.image_data ||
                    `${getApiBase()}${item.image_path
                      .replace(/\\/g, "/")
                      .replace(/^.*\/uploads\//, "/uploads/")}`
                  }
                  alt={item.kelas}
                  className="history-thumb"
                  onError={(e) => {
                    e.target.style.display = "none";
                  }}
                />
              )}
              <div className="history-info">
                <div className="history-kelas">
                  {item.kelas
                    .split("|")
                    .map((k) => k.replace(/_/g, " "))
                    .join(", ")}
                </div>
                <div className="history-meta">{formatDate(item.timestamp)}</div>
                <div className="history-meta">{item.rekomendasi}</div>
              </div>
              <span
                className="history-badge"
                style={{ backgroundColor: w.bg, color: w.text }}
              >
                {item.confidence}%
              </span>
            </div>
          );
        })}
      </div>
      <button
        className="btn btn-outline"
        onClick={fetchHistory}
        style={{ marginTop: 12 }}
      >
        <RefreshCw size={16} /> Refresh
      </button>
    </div>
  );
}

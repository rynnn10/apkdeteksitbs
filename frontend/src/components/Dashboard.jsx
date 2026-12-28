/* Updated: Kamis, 16-07-2026 13:00 WIB | v2.6.9 | Skip the /api/stats fetch entirely when there's no server reachable — no more "file:// not supported" console error */
import React, { useState, useEffect } from "react";
import { LayoutDashboard, BarChart3, RefreshCw, PieChart as PieChartIcon } from "lucide-react";
import { getApiBase, canReachServer } from "../lib/apiBase";
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";

const WARNA_MAP = {
  mentah: "#DC2626",
  kurang_matang: "#D97706",
  matang: "#16A34A",
  terlalu_matang: "#EA580C",
  busuk: "#6B21A8",
  tidak_dikenal: "#9CA3AF",
};

const LOCAL_HISTORY_KEY = "local_detection_history_v1";

function loadLocalHistory() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_HISTORY_KEY) || "[]");
  } catch {
    return [];
  }
}

function buildStatsFromHistory(history) {
  const per_kategori = {};
  const daily = {};
  history.forEach((item) => {
    // ponytail: item.kelas is "|"-joined for multi-TBS photos (e.g. "matang|mentah") —
    // count each real class, not the whole joined string as one fake category.
    const kelasList = (item.kelas || "tidak_dikenal").split("|");
    const tgl = item.timestamp?.slice(0, 10) || "";
    // same window as the server's get_stats(): the chart is "last 7 days"
    const recent = tgl >= new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
    if (recent && !daily[tgl]) daily[tgl] = {};
    kelasList.forEach((kelas) => {
      per_kategori[kelas] = (per_kategori[kelas] || 0) + 1;
      if (recent) daily[tgl][kelas] = (daily[tgl][kelas] || 0) + 1;
    });
  });
  return {
    total: history.length,
    per_kategori,
    daily,
  };
}

const LABEL_BAHASA = {
  mentah: "Mentah",
  kurang_matang: "Kurang Matang",
  matang: "Matang",
  terlalu_matang: "Terlalu Matang",
  busuk: "Busuk",
  tidak_dikenal: "Tidak terdeteksi",
};

export default function Dashboard() {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchStats();
  }, []);

  const fetchStats = async () => {
    if (!canReachServer()) {
      const localHistory = loadLocalHistory();
      setStats(localHistory.length ? buildStatsFromHistory(localHistory) : null);
      setLoading(false);
      return;
    }
    try {
      const res = await fetch(`${getApiBase()}/api/stats`);
      const serverData = await res.json();
      const localHistory = loadLocalHistory();
      const localStats = buildStatsFromHistory(localHistory);
      const combined = {
        total: (serverData.total || 0) + localStats.total,
        per_kategori: { ...serverData.per_kategori },
        daily: { ...serverData.daily },
      };
      Object.entries(localStats.per_kategori).forEach(([k, v]) => {
        combined.per_kategori[k] = (combined.per_kategori[k] || 0) + v;
      });
      Object.entries(localStats.daily).forEach(([tgl, kelasCounts]) => {
        if (!combined.daily[tgl]) combined.daily[tgl] = {};
        Object.entries(kelasCounts).forEach(([kelas, cnt]) => {
          combined.daily[tgl][kelas] = (combined.daily[tgl][kelas] || 0) + cnt;
        });
      });
      setStats(combined);
    } catch (e) {
      console.error("Gagal fetch stats:", e);
      setStats(
        loadLocalHistory().length
          ? buildStatsFromHistory(loadLocalHistory())
          : null,
      );
    } finally {
      setLoading(false);
    }
  };

  if (loading) return <div className="spinner" />;
  if (!stats || stats.total === 0) {
    return (
      <div className="empty-state">
        <LayoutDashboard size={48} className="empty-icon" />
        <p>Belum ada data untuk dashboard.</p>
        <p style={{ fontSize: "0.8rem" }}>
          Lakukan beberapa deteksi terlebih dahulu.
        </p>
      </div>
    );
  }

  const pieData = Object.entries(stats.per_kategori || {}).map(
    ([name, value]) => ({
      name: LABEL_BAHASA[name] || name,
      value,
      originalName: name,
    }),
  );

  // newest day first; bar length is relative to the busiest day
  const dailyData = Object.entries(stats.daily || {})
    .map(([tgl, counts]) => {
      const isi = Object.keys(WARNA_MAP).filter((k) => k !== "tidak_dikenal" && counts[k]).map((k) => [k, counts[k]]);
      return { tgl, isi, total: isi.reduce((n, [, v]) => n + v, 0) };
    })
    .filter((d) => d.total > 0)
    .sort((a, b) => b.tgl.localeCompare(a.tgl));
  const terbanyak = Math.max(1, ...dailyData.map((d) => d.total));
  const namaHari = (tgl) =>
    new Date(`${tgl}T12:00:00`).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "short" });

  return (
    <div>
      <h3 className="card-title">
        <LayoutDashboard size={18} style={{ verticalAlign: "-3px", marginRight: 6 }} />
        Dashboard Statistik
      </h3>

      {/* Stat cards */}
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-number" style={{ color: "#16A34A" }}>
            {stats.total}
          </div>
          <div className="stat-label">Total Deteksi</div>
        </div>
        {pieData.map((d) => (
          <div className="stat-card" key={d.originalName}>
            <div
              className="stat-number"
              style={{ color: WARNA_MAP[d.originalName] || "#6b7280" }}
            >
              {d.value}
            </div>
            <div className="stat-label">{d.name}</div>
          </div>
        ))}
      </div>

      {/* Pie chart */}
      <div className="card">
        <h4 className="card-title" style={{ fontSize: "0.95rem" }}>
          <PieChartIcon size={16} style={{ verticalAlign: "-3px", marginRight: 5 }} />
          Distribusi Kematangan TBS
        </h4>
        <ResponsiveContainer width="100%" height={260}>
          <PieChart>
            <Pie data={pieData} cx="50%" cy="50%" outerRadius={90} dataKey="value">
              {pieData.map((entry) => (
                <Cell
                  key={entry.originalName}
                  fill={WARNA_MAP[entry.originalName] || "#6b7280"}
                />
              ))}
            </Pie>
            <Tooltip />
            <Legend wrapperStyle={{ fontSize: "0.75rem" }} />
          </PieChart>
        </ResponsiveContainer>
      </div>

      {/* Bar chart harian */}
      {dailyData.length > 0 && (
        <div className="card">
          <h4 className="card-title" style={{ fontSize: "0.95rem" }}>
            <BarChart3 size={16} style={{ verticalAlign: "-3px", marginRight: 5 }} />
            Tren Harian (7 Hari Terakhir)
          </h4>
          {dailyData.map((d) => (
            <div className="hari" key={d.tgl}>
              <div className="hari-atas">
                <span>{namaHari(d.tgl)}</span>
                <strong>{d.total} tandan</strong>
              </div>
              <div className="hari-bar" style={{ width: `${(d.total / terbanyak) * 100}%` }}>
                {d.isi.map(([k, v]) => (
                  <div key={k} style={{ flex: v, backgroundColor: WARNA_MAP[k] }} />
                ))}
              </div>
              <div className="hari-rinci">
                {d.isi.map(([k, v]) => (
                  <span key={k}>
                    <i style={{ backgroundColor: WARNA_MAP[k] }} />
                    {LABEL_BAHASA[k]} <b>{v}</b>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <button
        className="btn btn-outline"
        onClick={fetchStats}
        style={{ marginTop: 4 }}
      >
        <RefreshCw size={16} /> Refresh Dashboard
      </button>
    </div>
  );
}

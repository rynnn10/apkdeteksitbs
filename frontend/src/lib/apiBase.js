/* Updated: Kamis, 16-07-2026 17:00 WIB | Accept a full https:// URL (cloud backend) in the same "server_ip" field, not just a bare LAN IP */
// ponytail: single source of truth for server base URL — Riwayat/Dashboard/DeteksiBaru
// all read the same saved IP instead of each guessing "/api" (which never resolves
// from the APK's file:// origin).
// A bare LAN IP (existing behavior, unchanged) still assumes port 8000. A
// full URL (e.g. a Hugging Face Space, "https://you.hf.space") is used as-is
// -- same field, same localStorage key, no new UI needed for cloud hosting.
// Exported so DeteksiBaru.jsx can apply the same rule to the serverIp it's
// still typing/probing, before it's saved to localStorage.
export function normalizeServerUrl(raw) {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  if (/^https?:\/\//.test(trimmed)) return trimmed.replace(/\/$/, "");
  return `http://${trimmed}:8000`;
}

export function getApiBase() {
  return normalizeServerUrl(localStorage.getItem("server_ip"));
}

export function isAndroidWebView() {
  return typeof window !== "undefined" && window.location.protocol === "file:";
}

// Same-origin relative fetch only works in browser/dev mode; inside the APK
// (file://) there's no server to reach at all unless the user saved an IP.
export function canReachServer() {
  return !isAndroidWebView() || !!localStorage.getItem("server_ip");
}

export function formatDateTime(value, locale = "en") {
  if (!value) return "";
  try {
    return new Intl.DateTimeFormat(locale === "ur" ? "ur-PK" : "en-GB", { dateStyle: "medium", timeStyle: "short", hour12: false }).format(new Date(value));
  } catch { return String(value); }
}
export function formatDuration(totalSeconds = 0, locale = "en") {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const pad = new Intl.NumberFormat(locale, { minimumIntegerDigits: 2 }).format;
  return h ? `${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}
export function participantName(value) {
  const label = typeof value === "string" ? value : value?.name || value?.email;
  return typeof label === "string" ? label : "";
}

export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

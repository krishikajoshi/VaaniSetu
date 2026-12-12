import type { LanguageCode } from "./domain";

const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");

export function formatIndiaDate(value: string, language: LanguageCode, time = false) {
  const instant = Date.parse(value);
  if (!Number.isFinite(instant)) return "";
  const date = new Date(instant + 330 * 60_000);
  const day = date.getUTCDate();
  const month = date.getUTCMonth();
  const year = date.getUTCFullYear();
  const label = language === "en-IN" ? `${day} ${months[month]} ${year}` : `${pad(day)}/${pad(month + 1)}/${year}`;
  if (!time) return label;
  const hour = date.getUTCHours();
  return language === "en-IN"
    ? `${label}, ${hour % 12 || 12}:${pad(date.getUTCMinutes())} ${hour < 12 ? "AM" : "PM"}`
    : `${label}, ${pad(hour)}:${pad(date.getUTCMinutes())}`;
}

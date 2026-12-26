// UI uses hours; persisted estimates and server validation remain in minutes.
export function parseEstimateHours(text: string): number | null {
  const normalized = text.trim().replace(",", ".");
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return null;
  const fraction = (normalized.split(".")[1] ?? "").replace(/0+$/, "");
  if (!["", "25", "5", "75"].includes(fraction)) return null;
  const quarters = Number(normalized) * 4;
  return Number.isInteger(quarters) && quarters >= 1 && quarters <= 48 ? quarters * 15 : null;
}

export function estimateNeighbors(text: string): number[] {
  const hours = Number(text.trim().replace(",", "."));
  if (!text.trim() || !Number.isFinite(hours)) return [0.25, 0.5];
  const lower = Math.max(0.25, Math.min(12, Math.floor(hours * 4) / 4));
  const upper = Math.max(0.25, Math.min(12, Math.ceil(hours * 4) / 4));
  return lower === upper ? [lower] : [lower, upper];
}

export function estimateText(minutes: string, locale: string): string {
  return minutes && !minutes.startsWith("hours:")
    ? new Intl.NumberFormat(locale, { maximumFractionDigits: 8 }).format(Number(minutes) / 60)
    : minutes.replace(/^hours:/, "");
}

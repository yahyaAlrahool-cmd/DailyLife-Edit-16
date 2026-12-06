export const DEFAULT_DAY_START_HOUR = 4;

export function clampDayStartHour(hour: number | undefined | null): number {
  if (typeof hour !== "number" || !Number.isFinite(hour)) {
    return DEFAULT_DAY_START_HOUR;
  }
  return Math.max(0, Math.min(12, Math.round(hour)));
}

/**
 * Returns local study day YYYY-MM-DD where a study day starts at `dayStartHour` (default 04:00).
 * Example: 03:30 local time on Dec 4 counts toward Dec 3 when dayStartHour = 4.
 */
export function getStudyDayKey(
  dateOrMs: Date | number = new Date(),
  dayStartHour = DEFAULT_DAY_START_HOUR,
): string {
  const d =
    typeof dateOrMs === "number"
      ? new Date(dateOrMs)
      : Number.isFinite(dateOrMs.getTime())
        ? new Date(dateOrMs.getTime())
        : new Date();

  const boundary = clampDayStartHour(dayStartHour);
  if (d.getHours() < boundary) {
    d.setDate(d.getDate() - 1);
  }
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function parseDayKeyUtcNoonMs(dayKey: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey.trim());
  if (!match) return NaN;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return Date.UTC(year, month - 1, day, 12, 0, 0, 0);
}

export function shiftDayKey(dayKey: string, deltaDays: number): string {
  const noonMs = parseDayKeyUtcNoonMs(dayKey);
  if (!Number.isFinite(noonMs)) return dayKey;
  const next = new Date(noonMs + deltaDays * 86_400_000);
  const y = next.getUTCFullYear();
  const m = String(next.getUTCMonth() + 1).padStart(2, "0");
  const d = String(next.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getDayKeyAgeDays(dayKey: string, referenceDayKey: string): number {
  const a = parseDayKeyUtcNoonMs(dayKey);
  const b = parseDayKeyUtcNoonMs(referenceDayKey);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 9999;
  return Math.round((b - a) / 86_400_000);
}

export function listRecentDayKeys(endDayKey: string, count: number): string[] {
  const safeCount = Math.max(1, Math.min(365, Math.floor(count)));
  const out: string[] = [];
  for (let i = safeCount - 1; i >= 0; i -= 1) {
    out.push(shiftDayKey(endDayKey, -i));
  }
  return out;
}

export function formatHourLabel(hour: number): string {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  return `${String(h).padStart(2, "0")}:00`;
}

export function buildStudyDayHoursOrder(dayStartHour = DEFAULT_DAY_START_HOUR): number[] {
  const start = clampDayStartHour(dayStartHour);
  const hours: number[] = [];
  for (let offset = 0; offset < 24; offset += 1) {
    hours.push((start + offset) % 24);
  }
  return hours;
}

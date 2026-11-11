import type { Cents } from "./types";

export const TIME_ZONE = "Africa/Johannesburg";

export function rand(cents: Cents): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const whole = abs % 100 === 0;
  return `${sign}R${whole ? abs / 100 : (abs / 100).toFixed(2)}`;
}

export function toCents(randAmount: number): Cents {
  return Math.round(randAmount * 100);
}

/** YYYY-MM-DD in South African time. */
export function dayKey(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

/** Whole calendar days between two instants, in South African time. */
export function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.parse(dayKey(fromIso) + "T00:00:00Z");
  const b = Date.parse(dayKey(toIso) + "T00:00:00Z");
  return Math.round((b - a) / 86_400_000);
}

export function isSameDay(a: string, b: string): boolean {
  return dayKey(a) === dayKey(b);
}

export function shortDate(iso: string): string {
  return new Intl.DateTimeFormat("en-ZA", { timeZone: TIME_ZONE, day: "numeric", month: "short" }).format(
    new Date(iso),
  );
}

export function clockTime(iso: string): string {
  return new Intl.DateTimeFormat("en-ZA", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

/** An ISO instant for HH:MM today in South African time (SAST is UTC+2, no daylight saving). */
export function todayAt(nowIso: string, hhmm: string): string {
  return new Date(`${dayKey(nowIso)}T${hhmm}:00+02:00`).toISOString();
}

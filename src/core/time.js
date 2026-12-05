/* Meridian · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Time-zone maths, using only Intl. Every instant is a UTC epoch in
// milliseconds; "local" means the wall clock of an IANA zone.

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

/** @typedef {{ year: number, month: number, day: number, hour: number, minute: number, second: number }} LocalParts */

/** @type {Map<string, Intl.DateTimeFormat>} */
const partFormatters = new Map();

/** @param {string} zone */
function formatterFor(zone) {
  let f = partFormatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    partFormatters.set(zone, f);
  }
  return f;
}

/**
 * The wall-clock fields of a zone at an instant.
 * @param {string} zone
 * @param {number} utcMs
 * @returns {LocalParts}
 */
export function localParts(zone, utcMs) {
  const bag = {};
  for (const p of formatterFor(zone).formatToParts(new Date(utcMs))) {
    if (p.type !== "literal") /** @type {any} */ (bag)[p.type] = Number(p.value);
  }
  const b = /** @type {any} */ (bag);
  return { year: b.year, month: b.month, day: b.day, hour: b.hour % 24, minute: b.minute, second: b.second };
}

/**
 * UTC offset of a zone at an instant, in whole minutes (east is positive).
 * @param {string} zone
 * @param {number} utcMs
 */
export function offsetMinutes(zone, utcMs) {
  const p = localParts(zone, utcMs);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const truncated = Math.floor(utcMs / 1000) * 1000;
  return Math.round((asUtc - truncated) / MIN);
}

/**
 * Minute of the local day (0 to 1439) at an instant.
 * @param {string} zone
 * @param {number} utcMs
 */
export function minuteOfDay(zone, utcMs) {
  const p = localParts(zone, utcMs);
  return p.hour * 60 + p.minute;
}

/**
 * The UTC instant at which a wall-clock time occurs in a zone. A time that
 * falls in a spring-forward gap is moved forward by the gap; an ambiguous
 * time in a fall-back overlap resolves to the earlier occurrence.
 * @param {string} zone
 * @param {number} y @param {number} mo @param {number} d @param {number} h @param {number} mi
 */
export function zonedToUtc(zone, y, mo, d, h = 0, mi = 0) {
  const local = Date.UTC(y, mo - 1, d, h, mi);
  const off1 = offsetMinutes(zone, local);
  let t = local - off1 * MIN;
  const off2 = offsetMinutes(zone, t);
  if (off2 !== off1) {
    const t2 = local - off2 * MIN;
    if (offsetMinutes(zone, t2) === off2) t = t2;
  }
  return t;
}

/**
 * Split "YYYY-MM-DD" into numbers. Returns null if the text isn't a real date.
 * @param {string} dateStr
 * @returns {{ y: number, mo: number, d: number } | null}
 */
export function parseDate(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return { y, mo, d };
}

/**
 * Add whole calendar days to a "YYYY-MM-DD" string.
 * @param {string} dateStr
 * @param {number} n
 */
export function addDays(dateStr, n) {
  const p = parseDate(dateStr);
  if (!p) throw new Error(`Not a date: ${dateStr}`);
  const t = new Date(Date.UTC(p.y, p.mo - 1, p.d + n));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
}

/**
 * The real start and end of a calendar day in a zone. The length is 23, 24
 * or 25 hours on days when clocks change (some zones shift by 30 minutes).
 * @param {string} zone
 * @param {string} dateStr
 * @returns {{ start: number, end: number, lengthMs: number }}
 */
export function dayWindow(zone, dateStr) {
  const p = parseDate(dateStr);
  if (!p) throw new Error(`Not a date: ${dateStr}`);
  const start = zonedToUtc(zone, p.y, p.mo, p.d);
  const end = zonedToUtc(zone, p.y, p.mo, p.d + 1);
  return { start, end, lengthMs: end - start };
}

/**
 * Wall-clock changes inside one calendar day of a zone. Returns [] when the
 * offset is the same all day. The instant is found to the minute by bisection.
 * @param {string} zone
 * @param {string} dateStr
 * @returns {{ at: number, before: number, after: number }[]}
 */
export function offsetChangesOn(zone, dateStr) {
  const { start, end } = dayWindow(zone, dateStr);
  const last = end - MIN;
  /** @type {{ at: number, before: number, after: number }[]} */
  const out = [];
  // Probe once an hour across the day; bisect any step where the offset moved.
  let a = start;
  let offA = offsetMinutes(zone, a);
  for (let b = Math.min(start + HOUR, last); ; b = Math.min(b + HOUR, last)) {
    const offB = offsetMinutes(zone, b);
    if (offB !== offA) {
      let lo = a;
      let hi = b;
      while (hi - lo > MIN) {
        const mid = Math.floor((lo + hi) / 2 / MIN) * MIN;
        if (offsetMinutes(zone, mid) === offA) lo = mid;
        else hi = mid;
      }
      out.push({ at: hi, before: offA, after: offB });
      offA = offB;
    }
    a = b;
    if (b >= last) break;
  }
  return out;
}

/**
 * "+05:30" style label for an offset in minutes.
 * @param {number} min
 */
export function formatOffset(min) {
  const sign = min < 0 ? "-" : "+";
  const abs = Math.abs(min);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

/**
 * Today's date in the device's own time zone, as "YYYY-MM-DD".
 * @param {Date} [now]
 */
export function localDateString(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

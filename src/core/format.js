/* Meridian · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Text for people: clock times, dates, zone names and the copyable invite.

import { formatOffset, localParts, offsetMinutes } from "./time.js";

/** @type {Map<string, Intl.DateTimeFormat>} */
const cache = new Map();

/** @param {string} key @param {() => Intl.DateTimeFormatOptions} opts */
function fmt(key, opts) {
  let f = cache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", opts());
    cache.set(key, f);
  }
  return f;
}

/**
 * "9:00 AM" or "09:00", in the zone's own clock.
 * @param {string} zone
 * @param {number} utcMs
 * @param {"12" | "24"} clock
 */
export function formatClock(zone, utcMs, clock) {
  if (clock === "24") {
    return fmt(`24|${zone}`, () => ({ timeZone: zone, hourCycle: "h23", hour: "2-digit", minute: "2-digit" })).format(utcMs);
  }
  return fmt(`12|${zone}`, () => ({ timeZone: zone, hour: "numeric", minute: "2-digit", hour12: true })).format(utcMs);
}

/**
 * "Tue, Dec 8" in the zone.
 * @param {string} zone
 * @param {number} utcMs
 */
export function formatDay(zone, utcMs) {
  return fmt(`day|${zone}`, () => ({ timeZone: zone, weekday: "short", month: "short", day: "numeric" })).format(utcMs);
}

/**
 * "Tuesday, 8 December 2026" for a date string, labelled from the zone's noon.
 * @param {string} zone
 * @param {number} utcMs
 */
export function formatLongDate(zone, utcMs) {
  return fmt(`long|${zone}`, () => ({ timeZone: zone, weekday: "long", day: "numeric", month: "long", year: "numeric" })).format(utcMs);
}

/**
 * "New York" for "America/New_York".
 * @param {string} zone
 */
export function cityName(zone) {
  const last = zone.split("/").pop() ?? zone;
  return last.replace(/_/g, " ");
}

/**
 * "UTC-04:00" label for a zone at an instant.
 * @param {string} zone
 * @param {number} utcMs
 */
export function utcLabel(zone, utcMs) {
  const off = offsetMinutes(zone, utcMs);
  return off === 0 ? "UTC" : `UTC${formatOffset(off)}`;
}

/**
 * The local hour and minute on a fixed reference, for the clock ticks.
 * @param {string} zone
 * @param {number} utcMs
 */
export function localHourMinute(zone, utcMs) {
  const p = localParts(zone, utcMs);
  return { hour: p.hour, minute: p.minute };
}

/**
 * A copyable plain-text invite. Each line gives the meeting in one person's
 * own local time, with the date when it differs from the reference day.
 * @param {{ title: string, startMs: number, endMs: number, zones: string[], clock: "12" | "24", durationMin: number }} o
 */
export function buildInvite(o) {
  const lines = [o.title.trim() || "Meeting", ""];
  lines.push(`${o.durationMin} minutes. Each person's local time:`);
  const refDay = formatDay(o.zones[0], o.startMs);
  for (const zone of o.zones) {
    const startDay = formatDay(zone, o.startMs);
    const endDay = formatDay(zone, o.endMs);
    const start = `${startDay}, ${formatClock(zone, o.startMs, o.clock)}`;
    const end = endDay === startDay ? formatClock(zone, o.endMs, o.clock) : `${endDay}, ${formatClock(zone, o.endMs, o.clock)}`;
    lines.push(`- ${cityName(zone)} (${zone}): ${start} to ${end}`);
  }
  lines.push("", `Reference time zone: ${o.zones[0]} (${refDay}).`);
  return lines.join("\n");
}

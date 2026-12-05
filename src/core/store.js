/* Meridian · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// What is saved in localStorage, and how older or damaged saves are read.

import { parseDate, localDateString } from "./time.js";

export const STORE_VERSION = 1;
export const DURATIONS = [30, 45, 60, 90, 120];

/**
 * @typedef {import("./planner.js").Place} Place
 * @typedef {object} State
 * @property {number} version
 * @property {Place[]} places       the first one is the reference zone
 * @property {string} date          "YYYY-MM-DD", in the reference zone
 * @property {number} durationMin
 * @property {"12" | "24"} clock
 * @property {string} title
 * @property {"system" | "light" | "dark"} theme
 * @property {boolean} sound
 */

/**
 * @param {Date} [now]
 * @returns {State}
 */
export function defaultState(now = new Date()) {
  return {
    version: STORE_VERSION,
    places: [],
    date: localDateString(now),
    durationMin: 60,
    clock: "12",
    title: "Meeting",
    theme: "system",
    sound: false,
  };
}

/** @param {unknown} zone */
export function isKnownZone(zone) {
  if (typeof zone !== "string" || zone.length === 0) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Whole hours, or halves, from 0 to 24. @param {unknown} h */
function validHour(h) {
  return typeof h === "number" && Number.isFinite(h) && h >= 0 && h <= 24 && (h * 2) % 1 === 0;
}

/**
 * Read a saved state. Anything unusable is replaced by the default for that
 * field, and `notice` says what was reset so the page can tell the user.
 * @param {unknown} raw
 * @param {Date} [now]
 * @returns {{ state: State, notice: string | null }}
 */
export function migrate(raw, now = new Date()) {
  const base = defaultState(now);
  if (raw === null || raw === undefined) return { state: base, notice: null };
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { state: base, notice: "Saved settings could not be read, so the page started fresh." };
  }
  const r = /** @type {Record<string, unknown>} */ (raw);
  /** @type {string[]} */
  const reset = [];
  const state = { ...base, version: STORE_VERSION };

  if (Array.isArray(r.places)) {
    state.places = r.places.flatMap((p, i) => {
      if (!p || typeof p !== "object") return [];
      const q = /** @type {Record<string, unknown>} */ (p);
      if (!isKnownZone(q.zone)) {
        reset.push("a place");
        return [];
      }
      const startOk = validHour(q.startHour) && validHour(q.endHour) && Number(q.startHour) < Number(q.endHour);
      if (!startOk) reset.push("working hours");
      return [
        {
          id: typeof q.id === "string" && q.id ? q.id : `place-${i}`,
          zone: /** @type {string} */ (q.zone),
          startHour: startOk ? Number(q.startHour) : 9,
          endHour: startOk ? Number(q.endHour) : 17,
        },
      ];
    });
  }
  if (typeof r.date === "string" && parseDate(r.date)) state.date = r.date;
  else if (r.date !== undefined) reset.push("the date");
  if (typeof r.durationMin === "number" && DURATIONS.includes(r.durationMin)) state.durationMin = r.durationMin;
  if (r.clock === "12" || r.clock === "24") state.clock = r.clock;
  if (typeof r.title === "string" && r.title.length <= 120) state.title = r.title;
  if (r.theme === "system" || r.theme === "light" || r.theme === "dark") state.theme = r.theme;
  if (typeof r.sound === "boolean") state.sound = r.sound;

  const notice = reset.length ? `Some saved settings were not valid and were reset (${[...new Set(reset)].join(", ")}).` : null;
  return { state, notice };
}

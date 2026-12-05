/* Meridian · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Overlap and ranking. The day is sampled in 15-minute steps of real elapsed
// time, so a day with a clock change is 23 or 25 hours long and each sample
// is compared with each person's own local clock.

import { MIN, dayWindow, minuteOfDay } from "./time.js";

export const STEP_MIN = 15;

/**
 * @typedef {object} Place
 * @property {string} id
 * @property {string} zone          IANA zone name
 * @property {number} startHour     working hours start, 0 to 24 (halves allowed)
 * @property {number} endHour       working hours end, 0 to 24, after the start
 */

/**
 * @typedef {object} Day
 * @property {number} start         UTC ms at local midnight of the reference zone
 * @property {number} end
 * @property {number} lengthMs
 * @property {number} steps         number of 15-minute samples in the day
 * @property {boolean[][]} inHours  inHours[placeIndex][step]
 * @property {boolean[]} everyone   true where every place is in its hours
 */

/**
 * @typedef {object} Slot
 * @property {number} startStep
 * @property {number} startMs
 * @property {number} endMs
 * @property {number} inside        how many places are fully inside their hours
 * @property {number} outsideMin    minutes outside working hours, summed over places
 * @property {boolean} everyone     true when every place is fully inside
 * @property {{ placeId: string, inside: boolean, outsideMin: number }[]} perPlace
 * @property {number} [rank]        1-based, set by rankSlots
 */

/**
 * Whether a place is inside its working hours at an instant.
 * @param {Place} place
 * @param {number} utcMs
 */
export function isWorking(place, utcMs) {
  const m = minuteOfDay(place.zone, utcMs);
  return m >= place.startHour * 60 && m < place.endHour * 60;
}

/**
 * Sample the reference day (the first place's zone) for every place.
 * @param {Place[]} places  at least one
 * @param {string} dateStr  "YYYY-MM-DD" in the reference zone
 * @returns {Day}
 */
export function buildDay(places, dateStr) {
  const win = dayWindow(places[0].zone, dateStr);
  const stepMs = STEP_MIN * MIN;
  const steps = Math.round(win.lengthMs / stepMs);
  const inHours = places.map((p) =>
    Array.from({ length: steps }, (_, k) => isWorking(p, win.start + k * stepMs)),
  );
  const everyone = Array.from({ length: steps }, (_, k) => inHours.every((row) => row[k]));
  return { start: win.start, end: win.end, lengthMs: win.lengthMs, steps, inHours, everyone };
}

/**
 * Contiguous runs of true, as half-open sample ranges.
 * @param {boolean[]} bools
 * @returns {{ from: number, to: number }[]}
 */
export function runs(bools) {
  /** @type {{ from: number, to: number }[]} */
  const out = [];
  let from = -1;
  for (let i = 0; i < bools.length; i++) {
    if (bools[i] && from < 0) from = i;
    if (!bools[i] && from >= 0) {
      out.push({ from, to: i });
      from = -1;
    }
  }
  if (from >= 0) out.push({ from, to: bools.length });
  return out;
}

/** Total minutes where every place is in hours. @param {Day} day */
export function sharedMinutes(day) {
  return day.everyone.filter(Boolean).length * STEP_MIN;
}

/**
 * Every meeting start on the day, every `startEveryMin` minutes, that ends
 * inside the day.
 * @param {Day} day
 * @param {Place[]} places
 * @param {number} durationMin
 * @param {number} [startEveryMin]
 * @returns {Slot[]}
 */
export function candidateSlots(day, places, durationMin, startEveryMin = 30) {
  const len = durationMin / STEP_MIN;
  const stride = startEveryMin / STEP_MIN;
  const stepMs = STEP_MIN * MIN;
  /** @type {Slot[]} */
  const slots = [];
  for (let k = 0; k + len <= day.steps; k += stride) {
    const perPlace = places.map((p, pi) => {
      let out = 0;
      for (let j = k; j < k + len; j++) if (!day.inHours[pi][j]) out++;
      return { placeId: p.id, inside: out === 0, outsideMin: out * STEP_MIN };
    });
    const inside = perPlace.filter((x) => x.inside).length;
    slots.push({
      startStep: k,
      startMs: day.start + k * stepMs,
      endMs: day.start + k * stepMs + durationMin * MIN,
      inside,
      outsideMin: perPlace.reduce((sum, x) => sum + x.outsideMin, 0),
      everyone: inside === places.length,
      perPlace,
    });
  }
  return slots;
}

/**
 * Best first: most people fully inside their hours, then the least time
 * outside hours in total, then the earliest start.
 * @param {Slot} a @param {Slot} b
 */
export function compareSlots(a, b) {
  return b.inside - a.inside || a.outsideMin - b.outsideMin || a.startMs - b.startMs;
}

/**
 * The top slots in ranking order. A slot is skipped if it overlaps a better
 * one already picked, so the choices are genuinely different times.
 * @param {Slot[]} slots
 * @param {number} [limit]
 * @returns {Slot[]}
 */
export function rankSlots(slots, limit = 5) {
  /** @type {Slot[]} */
  const picked = [];
  for (const s of [...slots].sort(compareSlots)) {
    if (picked.length >= limit) break;
    if (picked.every((p) => s.endMs <= p.startMs || s.startMs >= p.endMs)) {
      s.rank = picked.length + 1;
      picked.push(s);
    }
  }
  return picked;
}

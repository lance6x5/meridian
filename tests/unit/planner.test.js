/* Meridian · © 2026 Silverlight DevTech. All rights reserved. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDay, candidateSlots, compareSlots, rankSlots, runs, sharedMinutes } from "../../src/core/planner.js";

const place = (id, zone, startHour = 9, endHour = 17) => ({ id, zone, startHour, endHour });

test("overlap of two zones in winter", () => {
  // London 09-17 is 09:00-17:00 UTC. New York 09-17 EST is 14:00-22:00 UTC.
  const day = buildDay([place("l", "Europe/London"), place("n", "America/New_York")], "2026-01-15");
  assert.equal(sharedMinutes(day), 180);
});

test("overlap changes when New York changes clocks but London does not", () => {
  // 27 March: New York is EDT (UTC-4), London still GMT. Overlap is 13:00-17:00 UTC.
  const before = buildDay([place("l", "Europe/London"), place("n", "America/New_York")], "2026-03-27");
  assert.equal(sharedMinutes(before), 240);
  // 30 March: London has moved to BST (UTC+1). Overlap is 13:00-16:00 UTC.
  const after = buildDay([place("l", "Europe/London"), place("n", "America/New_York")], "2026-03-30");
  assert.equal(sharedMinutes(after), 180);
});

test("zones on opposite sides of the day never overlap", () => {
  const sydney = buildDay([place("l", "Europe/London"), place("s", "Australia/Sydney")], "2026-01-15");
  assert.equal(sharedMinutes(sydney), 0);
  const threeZones = buildDay(
    [place("n", "America/New_York"), place("l", "Europe/London"), place("d", "Asia/Dubai")],
    "2026-01-15",
  );
  assert.equal(sharedMinutes(threeZones), 0);
});

test("a half-hour zone with custom hours", () => {
  // Kolkata 09:00-12:00 is 03:30-06:30 UTC. London 00:00-24:00 covers all of it.
  const day = buildDay([place("l", "Europe/London", 0, 24), place("k", "Asia/Kolkata", 9, 12)], "2026-07-15");
  assert.equal(sharedMinutes(day), 180);
});

test("the day has 15-minute steps and follows the reference zone's clock change", () => {
  const day = buildDay([place("n", "America/New_York"), place("l", "Europe/London")], "2026-03-08");
  assert.equal(day.steps, 23 * 4);
  assert.equal(day.everyone.length, day.steps);
});

test("runs turns boolean samples into ranges", () => {
  assert.deepEqual(runs([false, true, true, false, true]), [{ from: 1, to: 3 }, { from: 4, to: 5 }]);
  assert.deepEqual(runs([true, true]), [{ from: 0, to: 2 }]);
  assert.deepEqual(runs([false]), []);
});

test("ranking: most people in hours first, then least time outside, then earliest", () => {
  const mk = (startMs, inside, outsideMin) => ({
    startMs,
    endMs: startMs + 60 * 60_000,
    startStep: 0,
    inside,
    outsideMin,
    everyone: inside === 3,
    perPlace: [],
  });
  const a = mk(1_000_000, 2, 0);
  const b = mk(2_000_000, 3, 30);
  const c = mk(3_000_000, 3, 0);
  const d = mk(500_000, 3, 0);
  const sorted = [a, b, c, d].sort(compareSlots);
  assert.deepEqual(sorted, [d, c, b, a]);
});

test("ranking skips slots that overlap a better one", () => {
  const slot = (startMs, inside) => ({ startMs, endMs: startMs + 60 * 60_000, startStep: 0, inside, outsideMin: 0, everyone: inside === 2, perPlace: [] });
  const ranked = rankSlots([slot(0, 2), slot(30 * 60_000, 2), slot(60 * 60_000, 2), slot(120 * 60_000, 1)], 5);
  assert.deepEqual(ranked.map((s) => s.startMs), [0, 60 * 60_000, 120 * 60_000]);
  assert.deepEqual(ranked.map((s) => s.rank), [1, 2, 3]);
});

test("for a real pair, the top meeting times fit everyone and the earliest comes first", () => {
  // New York and London, 15 January 2026. Both are in hours from 14:00 UTC.
  const places = [place("l", "Europe/London"), place("n", "America/New_York")];
  const day = buildDay(places, "2026-01-15");
  const ranked = rankSlots(candidateSlots(day, places, 60, 30), 3);
  assert.equal(ranked.length, 3);
  assert.ok(ranked.every((s) => s.everyone), "all top slots fit everyone");
  assert.equal(ranked[0].startMs, Date.UTC(2026, 0, 15, 14));
  assert.ok(ranked[1].startMs >= ranked[0].endMs, "picks do not overlap");
});

test("when nobody overlaps, the closest slots still rank by how many are in hours", () => {
  const places = [place("l", "Europe/London"), place("s", "Australia/Sydney")];
  const day = buildDay(places, "2026-01-15");
  const ranked = rankSlots(candidateSlots(day, places, 60, 30), 5);
  assert.ok(ranked.length > 0);
  assert.ok(ranked.every((s) => !s.everyone));
  for (let i = 1; i < ranked.length; i++) assert.ok(ranked[i - 1].inside >= ranked[i].inside);
});

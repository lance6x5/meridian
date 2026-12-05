/* Meridian · © 2026 Silverlight DevTech. All rights reserved. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildInvite, cityName, formatClock, formatDay } from "../../src/core/format.js";
import { defaultState, migrate } from "../../src/core/store.js";
import { searchZones, zoneList } from "../../src/core/zones.js";
import { FALLBACK_ZONES } from "../../src/data/zones.js";

const jan15 = Date.UTC(2026, 0, 15, 14, 0); // 14:00 UTC

test("clock times follow the chosen clock and the zone", () => {
  assert.equal(formatClock("Europe/London", jan15, "24"), "14:00");
  assert.equal(formatClock("America/New_York", jan15, "24"), "09:00");
  assert.equal(formatClock("America/New_York", jan15, "12"), "9:00 AM");
  assert.equal(formatClock("Europe/London", jan15, "12"), "2:00 PM");
  assert.equal(formatClock("Asia/Kolkata", jan15, "24"), "19:30");
});

test("day names and city names", () => {
  assert.equal(formatDay("America/New_York", jan15), "Thu, Jan 15");
  assert.equal(cityName("America/New_York"), "New York");
  assert.equal(cityName("UTC"), "UTC");
});

test("the invite gives each place its own local time, and shows the next day when it changes", () => {
  const text = buildInvite({
    title: "Launch review",
    startMs: jan15,
    endMs: jan15 + 60 * 60_000,
    zones: ["Europe/London", "America/New_York", "Asia/Tokyo"],
    clock: "24",
    durationMin: 60,
  });
  assert.ok(text.startsWith("Launch review\n"));
  assert.ok(text.includes("- London (Europe/London): Thu, Jan 15, 14:00 to 15:00"));
  assert.ok(text.includes("- New York (America/New_York): Thu, Jan 15, 09:00 to 10:00"));
  // Tokyo is 23:00 on the same day, and the end crosses midnight after the start.
  assert.ok(text.includes("- Tokyo (Asia/Tokyo): Thu, Jan 15, 23:00 to Fri, Jan 16, 00:00"));
});

test("a saved state from a clean install gets today's date and sensible defaults", () => {
  const now = new Date(2026, 11, 4, 10, 0);
  const { state, notice } = migrate(null, now);
  assert.equal(notice, null);
  assert.equal(state.date, "2026-12-04");
  assert.deepEqual(state.places, []);
  assert.equal(state.durationMin, 60);
  assert.equal(state.clock, "12");
  assert.equal(state.sound, false);
  assert.deepEqual(defaultState(now).places, []);
});

test("valid saved places survive, and invalid pieces are reset with a notice", () => {
  const saved = {
    places: [
      { id: "a", zone: "Europe/London", startHour: 8.5, endHour: 16 },
      { id: "b", zone: "Not/AZone", startHour: 9, endHour: 17 },
      { id: "c", zone: "America/New_York", startHour: 17, endHour: 9 },
    ],
    date: "2026-02-30",
    durationMin: 999,
    clock: "24",
    theme: "dark",
    sound: true,
  };
  const { state, notice } = migrate(saved, new Date(2026, 0, 1));
  assert.equal(state.places.length, 2);
  assert.deepEqual(state.places[0], { id: "a", zone: "Europe/London", startHour: 8.5, endHour: 16 });
  assert.equal(state.places[1].startHour, 9, "bad hours fall back to 9 to 17");
  assert.equal(state.date, "2026-01-01", "an impossible date falls back to today");
  assert.equal(state.durationMin, 60);
  assert.equal(state.clock, "24");
  assert.equal(state.theme, "dark");
  assert.equal(state.sound, true);
  assert.match(notice, /were not valid and were reset/);
});

test("a save that is not an object starts fresh with a friendly notice", () => {
  const { state, notice } = migrate([1, 2, 3], new Date(2026, 0, 1));
  assert.deepEqual(state.places, []);
  assert.match(notice, /could not be read/);
});

test("zone search matches words, ignores case, and puts city-prefix matches first", () => {
  const list = zoneList(null);
  assert.equal(list.includes("UTC"), true);
  const hits = searchZones(list, "lon");
  assert.equal(hits[0], "Europe/London");
  assert.ok(searchZones(list, "new york").includes("America/New_York"));
  assert.deepEqual(searchZones(list, "   "), []);
  assert.deepEqual(searchZones(list, "zzqq"), []);
});

test("the browser's own zone list is used when it is usable, else the fallback", () => {
  assert.equal(zoneList(["A/B"]).includes("Europe/London"), true, "too short, so fallback");
  const big = Array.from({ length: 30 }, (_, i) => `Zone/Number${i}`);
  assert.ok(zoneList(big).includes("Zone/Number3"));
  assert.ok(!zoneList(big).includes("Europe/London"));
  assert.ok(FALLBACK_ZONES.every((z) => zoneList(null).includes(z)));
});

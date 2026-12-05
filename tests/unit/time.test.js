/* Meridian · © 2026 Silverlight DevTech. All rights reserved. */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addDays, dayWindow, formatOffset, localParts, offsetChangesOn, offsetMinutes, parseDate, zonedToUtc, MIN, HOUR,
} from "../../src/core/time.js";

const iso = (s) => Date.parse(s);

test("offsets follow daylight saving in several zones", () => {
  assert.equal(offsetMinutes("America/New_York", iso("2026-01-15T12:00Z")), -300);
  assert.equal(offsetMinutes("America/New_York", iso("2026-07-15T12:00Z")), -240);
  assert.equal(offsetMinutes("Europe/London", iso("2026-01-15T12:00Z")), 0);
  assert.equal(offsetMinutes("Europe/London", iso("2026-07-15T12:00Z")), 60);
  assert.equal(offsetMinutes("Asia/Kolkata", iso("2026-07-15T12:00Z")), 330);
  assert.equal(offsetMinutes("Asia/Kathmandu", iso("2026-07-15T12:00Z")), 345);
});

test("Lord Howe uses a 30-minute daylight shift", () => {
  assert.equal(offsetMinutes("Australia/Lord_Howe", iso("2026-01-15T00:00Z")), 660);
  assert.equal(offsetMinutes("Australia/Lord_Howe", iso("2026-07-15T00:00Z")), 630);
  assert.equal(formatOffset(630), "+10:30");
  assert.equal(formatOffset(-300), "-05:00");
});

test("zonedToUtc is the inverse of localParts across zones and seasons", () => {
  const zones = ["America/New_York", "Europe/London", "Australia/Lord_Howe", "Asia/Kolkata", "Pacific/Chatham"];
  const instants = ["2026-01-15T09:30:00Z", "2026-03-08T07:30:00Z", "2026-07-01T20:00:00Z", "2026-10-25T01:15:00Z"];
  for (const zone of zones) {
    for (const s of instants) {
      const t = iso(s);
      const p = localParts(zone, t);
      assert.equal(zonedToUtc(zone, p.year, p.month, p.day, p.hour, p.minute), t, `${zone} ${s}`);
    }
  }
});

test("a meeting time on a clock-change day lands on the right instant", () => {
  // 09:00 in New York on 9 March 2026 is after the change (EDT, UTC-4).
  assert.equal(zonedToUtc("America/New_York", 2026, 3, 9, 9), iso("2026-03-09T13:00Z"));
  // 09:00 in New York on 7 March 2026 is still EST (UTC-5).
  assert.equal(zonedToUtc("America/New_York", 2026, 3, 7, 9), iso("2026-03-07T14:00Z"));
});

test("day lengths are 23, 24 or 25 hours on clock-change days", () => {
  assert.equal(dayWindow("America/New_York", "2026-03-08").lengthMs, 23 * HOUR);
  assert.equal(dayWindow("America/New_York", "2026-11-01").lengthMs, 25 * HOUR);
  assert.equal(dayWindow("America/New_York", "2026-06-10").lengthMs, 24 * HOUR);
  assert.equal(dayWindow("Europe/London", "2026-03-29").lengthMs, 23 * HOUR);
  assert.equal(dayWindow("Europe/London", "2026-10-25").lengthMs, 25 * HOUR);
  assert.equal(dayWindow("Australia/Lord_Howe", "2026-04-05").lengthMs, 24.5 * HOUR);
  assert.equal(dayWindow("Australia/Lord_Howe", "2026-10-04").lengthMs, 23.5 * HOUR);
});

test("New York changes clocks at 2:00 EST on 8 March 2026", () => {
  const changes = offsetChangesOn("America/New_York", "2026-03-08");
  assert.equal(changes.length, 1);
  assert.equal(changes[0].at, iso("2026-03-08T07:00Z"));
  assert.equal(changes[0].before, -300);
  assert.equal(changes[0].after, -240);
});

test("London changes clocks at 01:00 UTC on 29 March 2026, and not on a normal day", () => {
  const spring = offsetChangesOn("Europe/London", "2026-03-29");
  assert.equal(spring.length, 1);
  assert.equal(spring[0].at, iso("2026-03-29T01:00Z"));
  assert.deepEqual(offsetChangesOn("Europe/London", "2026-06-10"), []);
});

test("Lord Howe changes by half an hour on both transition days", () => {
  const april = offsetChangesOn("Australia/Lord_Howe", "2026-04-05");
  assert.equal(april.length, 1);
  assert.equal(april[0].before - april[0].after, 30);
  const october = offsetChangesOn("Australia/Lord_Howe", "2026-10-04");
  assert.equal(october.length, 1);
  assert.equal(october[0].after - october[0].before, 30);
});

test("dates are validated and added without time-zone drift", () => {
  assert.deepEqual(parseDate("2026-02-28"), { y: 2026, mo: 2, d: 28 });
  assert.equal(parseDate("2026-02-30"), null);
  assert.equal(parseDate("26-02-28"), null);
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-03-07", 1), "2026-03-08");
  assert.equal(addDays("2026-03-08", -1), "2026-03-07");
  assert.equal(MIN, 60000);
});

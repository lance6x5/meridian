/* Meridian · © 2026 Silverlight DevTech. All rights reserved. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIcs, escapeText, foldLine, meetingUid, unfold, utcStamp } from "../../src/core/ics.js";

const start = Date.UTC(2026, 0, 15, 14, 0);
const end = Date.UTC(2026, 0, 15, 15, 0);
const stamp = Date.UTC(2026, 0, 10, 8, 30, 15);

function event(overrides = {}) {
  return buildIcs({
    uid: "20260115T140000Z-0a1b2c3d@meridian.invalid",
    title: "Planning",
    description: "Line one\nLine two",
    startMs: start,
    endMs: end,
    stampMs: stamp,
    organizerZone: "Europe/London",
    ...overrides,
  });
}

test("the calendar has the required structure, in order", () => {
  const lines = event().split("\r\n").filter(Boolean);
  assert.equal(lines[0], "BEGIN:VCALENDAR");
  assert.equal(lines[lines.length - 1], "END:VCALENDAR");
  const keys = lines.map((l) => l.split(":")[0]);
  for (const k of ["VERSION", "PRODID", "CALSCALE", "METHOD", "X-WR-TIMEZONE", "BEGIN", "UID", "DTSTAMP", "DTSTART", "DTEND", "SUMMARY", "END"]) {
    assert.ok(keys.includes(k), `missing ${k}`);
  }
  assert.ok(keys.indexOf("BEGIN") < keys.indexOf("UID"));
  assert.ok(keys.indexOf("DTSTART") < keys.indexOf("DTEND"));
  assert.equal(lines.filter((l) => l === "BEGIN:VEVENT").length, 1);
  assert.equal(lines.filter((l) => l === "END:VEVENT").length, 1);
});

test("times are UTC, and no VTIMEZONE block is needed", () => {
  const text = event();
  assert.match(text, /^DTSTART:20260115T140000Z\r$/m);
  assert.match(text, /^DTEND:20260115T150000Z\r$/m);
  assert.match(text, /^DTSTAMP:20260110T083015Z\r$/m);
  assert.doesNotMatch(text, /VTIMEZONE/);
  assert.equal(utcStamp(start), "20260115T140000Z");
});

test("line endings are CRLF everywhere, with a final CRLF", () => {
  const text = event();
  assert.equal(text.replace(/\r\n/g, "").includes("\n"), false, "no bare LF");
  assert.ok(text.endsWith("\r\n"));
});

test("escaping covers backslash, semicolon, comma and newline", () => {
  assert.equal(escapeText("a,b;c\\d"), "a\\,b\\;c\\\\d");
  assert.equal(escapeText("one\ntwo\r\nthree\rfour"), "one\\ntwo\\nthree\\nfour");
  assert.equal(escapeText("plain text"), "plain text");
});

test("a title with punctuation and a newline stays one valid property", () => {
  const title = "Sync, planning; Q1\nnotes \\ final";
  const text = event({ title });
  const unfolded = unfold(text).split("\r\n");
  const summary = unfolded.find((l) => l.startsWith("SUMMARY:"));
  assert.equal(summary, "SUMMARY:Sync\\, planning\\; Q1\\nnotes \\\\ final");
  // The newline must not have split the property onto a new line.
  assert.equal(unfolded.filter((l) => l.startsWith("SUMMARY")).length, 1);
});

test("description newlines are escaped and survive unfolding", () => {
  const text = unfold(event({ description: "Local times:\n- London, 14:00\n- New York; 09:00" }));
  assert.ok(text.includes("DESCRIPTION:Local times:\\n- London\\, 14:00\\n- New York\\; 09:00"));
});

test("long lines are folded at 75 octets and unfold back exactly", () => {
  const long = `Meeting with a very long title ${"ünïcödé ".repeat(12)}and emoji 🌍🌍🌍 at the end, with punctuation; ok`;
  const folded = foldLine(long);
  for (const physical of folded.split("\r\n")) {
    assert.ok(new TextEncoder().encode(physical).length <= 75, `line too long: ${physical}`);
  }
  for (const continuation of folded.split("\r\n").slice(1)) {
    assert.ok(continuation.startsWith(" "), "continuation lines start with a space");
  }
  assert.equal(unfold(folded), long);
});

test("folding never splits a multi-byte character", () => {
  const folded = foldLine("🌍".repeat(40));
  const parts = folded.split("\r\n").map((p) => p.replace(/^ /, ""));
  assert.equal(parts.join(""), "🌍".repeat(40));
  for (const p of parts) assert.equal(p.length % 2, 0, "emoji are two UTF-16 units and stay whole");
});

test("the same meeting always gets the same UID, and a different one gets a different UID", () => {
  const a = meetingUid(start, ["Europe/London", "America/New_York"], 60);
  assert.equal(a, meetingUid(start, ["Europe/London", "America/New_York"], 60));
  assert.notEqual(a, meetingUid(start, ["America/New_York", "Europe/London"], 60));
  assert.notEqual(a, meetingUid(start + 3600_000, ["Europe/London", "America/New_York"], 60));
  assert.match(a, /^20260115T140000Z-[0-9a-f]{8}@meridian\.invalid$/);
});

/* Meridian · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// iCalendar (RFC 5545) for one meeting.
//
// Times are written in UTC ("...Z"). That is the choice made here: a UTC
// instant needs no VTIMEZONE block, so the file imports correctly into any
// calendar app, and each app shows it in the viewer's own zone. The
// organiser's zone is kept in X-WR-TIMEZONE so the calendar shows it too.

const enc = new TextEncoder();

/**
 * Escape text for a TEXT property value (RFC 5545 section 3.3.11).
 * @param {string} s
 */
export function escapeText(s) {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/**
 * Fold a content line at 75 octets. Continuation lines start with one space,
 * and a character is never split across two lines.
 * @param {string} line
 */
export function foldLine(line) {
  /** @type {string[]} */
  const parts = [];
  let cur = "";
  let len = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const max = parts.length === 0 ? 75 : 74;
    if (len + n > max) {
      parts.push(cur);
      cur = ch;
      len = n;
    } else {
      cur += ch;
      len += n;
    }
  }
  parts.push(cur);
  return parts.map((p, i) => (i === 0 ? p : ` ${p}`)).join("\r\n");
}

/**
 * Undo folding, for tests and for reading files back.
 * @param {string} text
 */
export function unfold(text) {
  return text.replace(/\r\n[ \t]/g, "");
}

/**
 * UTC timestamp in basic form, e.g. 20261208T140000Z.
 * @param {number} utcMs
 */
export function utcStamp(utcMs) {
  return new Date(utcMs).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

/**
 * A UID that stays the same for the same meeting, so re-downloading the file
 * updates the event in the calendar instead of adding a copy.
 * @param {number} startMs
 * @param {readonly string[]} zones
 * @param {number} durationMin
 */
export function meetingUid(startMs, zones, durationMin) {
  // FNV-1a over the facts that define the meeting.
  let h = 0x811c9dc5;
  for (const ch of `${startMs}|${durationMin}|${zones.join(",")}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193);
  }
  return `${utcStamp(startMs)}-${(h >>> 0).toString(16).padStart(8, "0")}@meridian.invalid`;
}

/**
 * @param {{ uid: string, title: string, description: string, startMs: number, endMs: number, stampMs: number, organizerZone: string }} e
 * @returns {string} the calendar, CRLF line endings, ending with CRLF
 */
export function buildIcs(e) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Silverlight DevTech//Meridian//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-TIMEZONE:${e.organizerZone}`,
    "BEGIN:VEVENT",
    `UID:${e.uid}`,
    `DTSTAMP:${utcStamp(e.stampMs)}`,
    `DTSTART:${utcStamp(e.startMs)}`,
    `DTEND:${utcStamp(e.endMs)}`,
    `SUMMARY:${escapeText(e.title)}`,
    `DESCRIPTION:${escapeText(e.description)}`,
    "STATUS:CONFIRMED",
    "TRANSP:OPAQUE",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

# Meridian

Meridian is a time zone and meeting planner. Add the places your people work in, set each place's working hours, and it shows the hours everyone can meet on a chosen day, ranks the best meeting times, and shares the time as copyable text or a calendar file.

Use it online: https://lance6x5.github.io/meridian/

## Run it

The app has no build step and no packages. Everything runs on this device.

- Windows: double-click `start.cmd`. It uses Node.js if it is installed, otherwise the PowerShell server built into Windows.
- Mac or Linux: run `./start.command` (or double-click it on a Mac). Needs Node.js 22 or later.
- Anywhere with Node.js: `node scripts/serve.mjs --open` serves http://localhost:5244/.

Once the page has loaded for the first time, it keeps working offline.

## Features

- **Places.** Search the list of IANA time zones by city or region. The list comes from the browser (`Intl.supportedValuesOf("timeZone")`), with a built-in list used only if the browser cannot provide one. Up to eight places.
- **Working hours, per place.** Each place has its own start and end hour, from 0 to 24, in whole or half hours. A day must end after it starts.
- **Timeline.** A 24-hour view of the reference place's day, with each place's working hours as a bar, and the shared hours shaded across all of them. A "now" line moves along the day.
- **Reference place.** The first place sets the date and the timeline. Use "Make reference" to change it.
- **Best meeting times.** Every 30-minute start is scored and the top five are shown, ranked by how many people are fully in their hours, then by the least time outside hours, then by the earliest start. Times that overlap a better option are skipped, so the choices are different times.
- **Dates and daylight saving.** Times are computed from the zone's real offsets for the exact date, not from a fixed offset. When a zone changes its clocks on the chosen date, a warning says so, and the timeline uses the real elapsed time (a 23-hour or 25-hour day, or a half-hour shift in zones such as Lord Howe).
- **12- and 24-hour clock.** One setting for the whole page and every invite.
- **Invite text.** A plain-text invite with each person's local time, including the date when it falls on another day.
- **Calendar file (.ics).** See the decision below.
- **Themes.** Light (map-paper cream and navy ink, like an antique atlas), dark (a night-sky chart in navy, cream and gold), or matching the system, remembered on this device.
- **Sound.** An optional soft chime when a milestone is reached (shared time found, invite copied). Off by default.

## Calendar file: the choice

The `.ics` file writes each start and end time in UTC (for example `DTSTART:20261208T140000Z`), not as `DTSTART;TZID=...` with a `VTIMEZONE` block.

Why: a UTC instant needs no time-zone definitions, so the file imports correctly into the common calendar apps, and each app shows the meeting in the viewer's own zone. A `VTIMEZONE` block copied from one zone's rules can drift from what each app expects. The organiser's zone is kept in `X-WR-TIMEZONE` so calendars that honour it show the time in that zone. The `UID` is stable for the same meeting, so downloading it again updates the event rather than adding a copy. Text fields are escaped (backslash, semicolon, comma and newline), and long lines are folded at 75 octets.

## Privacy

Meridian runs entirely in the browser. It makes no network requests of its own. Places, hours and settings are kept in the browser's local storage on this device. The page's Content Security Policy allows only the app's own files.

## Tests

```
node --test "tests/unit/**/*.test.js"   # unit tests: time zones, DST days, overlap, ranking, ICS, storage, contrast, pages-ready checks
node scripts/typecheck.mjs              # type check the JavaScript (uses the TypeScript that ships with VS Code; set TYPESCRIPT_PATH to use another copy)
node scripts/test-browser.mjs           # headless Chrome or Edge, real keyboard and mouse input, root and /meridian/ paths, offline reload
```

Set `CHROME_PATH` if the browser is somewhere unusual. `npm test` runs all three.

## Layout

- `index.html`, `src/styles.css`: the page and its styles
- `src/app.js`: the page logic (wiring only)
- `src/core/`: pure logic (time, planner, format, ics, store, zones), with no DOM
- `src/data/zones.js`: the fallback zone list
- `src/effects.js`: star bursts, the chime and count-ups (all off under reduced motion)
- `sw.js`, `manifest.webmanifest`, `icon.svg`: offline use and installation
- `fonts/`: the two typefaces, Libre Bodoni and Public Sans (SIL Open Font License; files and SHA-256 in `THIRD-PARTY-NOTICES.md`)
- `scripts/`: the local server, type check and browser test runner

## Limits

- Working hours must fall within one day (start before end). A shift across midnight is entered as two places or as the full day.
- Working hours apply every day, including weekends.
- Times that do not exist on a clock-change day (for example 02:30 on a spring-forward night) are moved to the first moment after the change.
- The app keeps its own copy of the zone list only as a fallback; the browser's list is used when available.

/* Meridian · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// The page: wires the pure core (time, planner, format, ics, store) to the DOM.

import { APP_VERSION } from "./version.js";
import { HOUR, MIN, dayWindow, formatOffset, localParts, offsetChangesOn, parseDate } from "./core/time.js";
import { buildDay, candidateSlots, rankSlots, runs, sharedMinutes } from "./core/planner.js";
import { buildInvite, cityName, formatClock, formatDay, utcLabel } from "./core/format.js";
import { buildIcs, meetingUid } from "./core/ics.js";
import { searchZones, zoneList } from "./core/zones.js";
import { DURATIONS, defaultState, migrate } from "./core/store.js";
import { burst, chime, countTo, reducedMotion } from "./effects.js";

/**
 * @typedef {import("./core/planner.js").Place} Place
 * @typedef {import("./core/planner.js").Day} Day
 * @typedef {import("./core/planner.js").Slot} Slot
 * @typedef {import("./core/store.js").State} State
 * @typedef {{ day: Day | null, ranked: Slot[], selected: Slot | null }} Plan
 */

const STORAGE_KEY = "meridian.v1";
const MAX_PLACES = 8;

/** Spark colours for celebrations, read from the current theme. @returns {string[]} */
function sparkColors() {
  const cs = getComputedStyle(document.documentElement);
  return ["--fx-1", "--fx-2", "--fx-3"].map((n) => cs.getPropertyValue(n).trim()).filter(Boolean);
}

/** @param {string} id @returns {any} */
const $ = (id) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el;
};

/**
 * Small element builder. Text goes in as text, never as HTML.
 * @param {string} tag
 * @param {Record<string, string | boolean | number>} [attrs]
 * @param {(Node | string | null | undefined | false)[]} kids
 * @returns {any}
 */
function h(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "text") node.textContent = String(v);
    else if (typeof v === "boolean" && !k.startsWith("aria-")) {
      // Presence attributes (hidden, role-less flags): on means present.
      if (v) node.setAttribute(k, "");
    } else node.setAttribute(k, String(v));
  }
  for (const kid of kids) if (kid) node.append(kid);
  return node;
}

/**
 * A copy of one of the page's inline SVG icons (kept in <template id="icon-...">).
 * @param {string} name
 * @returns {Node}
 */
function icon(name) {
  const t = /** @type {HTMLTemplateElement} */ ($(`icon-${name}`));
  return /** @type {Element} */ (t.content.firstElementChild).cloneNode(true);
}

/** @type {State} */
let S = defaultState();
/** @type {Plan} */
let current = { day: null, ranked: [], selected: null };
/** @type {number | null} */
let selectedStart = null;
/** @type {number | null} */
let lastShared = null;
/** @type {string[]} */
let zoneMatches = [];
let activeMatch = -1;
const zones = zoneList(supportedZones());
const mq = matchMedia("(prefers-color-scheme: dark)");

/** @returns {readonly string[] | null} */
function supportedZones() {
  try {
    return typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : null;
  } catch {
    return null;
  }
}

/** @param {string} msg @param {"info" | "error"} [kind] */
function flash(msg, kind = "info") {
  const n = $("notice");
  n.textContent = msg;
  n.className = `notice ${kind}`;
  n.hidden = msg === "";
}

function newId() {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/** Save, then redraw everything. Returns false if the browser refused to save. */
function commit() {
  let saved = true;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(S));
  } catch {
    saved = false;
  }
  renderAll();
  if (!saved) flash("This browser won't keep your places after you close the page. Allow site storage to keep them.", "error");
  return saved;
}

/** @returns {Plan} */
function makePlan() {
  if (S.places.length === 0) return { day: null, ranked: [], selected: null };
  let day;
  try {
    day = buildDay(S.places, S.date);
  } catch {
    flash("That date can't be used. Pick another date.", "error");
    return { day: null, ranked: [], selected: null };
  }
  const ranked = S.places.length >= 2 ? rankSlots(candidateSlots(day, S.places, S.durationMin, 30), 5) : [];
  const selected = ranked.find((s) => s.startMs === selectedStart) ?? ranked[0] ?? null;
  selectedStart = selected ? selected.startMs : null;
  return { day, ranked, selected };
}

function renderAll() {
  current = makePlan();
  renderTop();
  renderPlaces();
  renderWhen();
  renderChart();
  renderSlots();
  renderShare();
  updateNow();
}

// ---- Top bar: theme, clock, sound -------------------------------------

/** @returns {"light" | "dark"} */
function resolvedTheme() {
  if (S.theme === "system") return mq.matches ? "dark" : "light";
  return S.theme;
}

/** @param {boolean} [animate] cross-fade the page (View Transitions API, where supported) */
function applyTheme(animate = true) {
  const set = () => {
    document.documentElement.dataset.theme = resolvedTheme();
  };
  const doc = /** @type {any} */ (document);
  if (animate && typeof doc.startViewTransition === "function" && !reducedMotion()) doc.startViewTransition(set);
  else set();
}

function renderTop() {
  $("theme").value = S.theme;
  $("clock").value = S.clock;
  const title = /** @type {HTMLInputElement} */ ($("title"));
  if (document.activeElement !== title && title.value !== S.title) title.value = S.title;
  const sound = $("sound");
  sound.setAttribute("aria-pressed", String(S.sound));
  $("sound-label").textContent = S.sound ? "Sound on" : "Sound off";
  document.documentElement.dataset.theme = resolvedTheme();
}

// ---- Places ------------------------------------------------------------

/** @param {number} n @param {"12" | "24"} clock */
function hourText(n, clock) {
  const hh = Math.floor(n) % 24;
  const mm = Math.round((n - Math.floor(n)) * 60);
  if (clock === "24") return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  const h12 = hh % 12 || 12;
  const ampm = hh < 12 ? "AM" : "PM";
  return mm === 0 ? `${h12} ${ampm}` : `${h12}:${String(mm).padStart(2, "0")} ${ampm}`;
}

function renderPlaces() {
  const list = $("places");
  list.replaceChildren();
  S.places.forEach((p, i) => {
    const city = cityName(p.zone);
    const li = h("li", { class: "place", "data-id": p.id });
    li.style.setProperty("--i", String(i));
    const fieldStart = h("label", { class: "hour-field" },
      h("span", { text: "Starts (hour)" }),
      h("input", {
        type: "number", min: "0", max: "24", step: "0.5", inputmode: "decimal",
        value: String(p.startHour), "data-field": "start", "data-id": p.id,
        "aria-label": `Working hours start for ${city}, hour from 0 to 24`,
      }),
    );
    const fieldEnd = h("label", { class: "hour-field" },
      h("span", { text: "Ends (hour)" }),
      h("input", {
        type: "number", min: "0", max: "24", step: "0.5", inputmode: "decimal",
        value: String(p.endHour), "data-field": "end", "data-id": p.id,
        "aria-label": `Working hours end for ${city}, hour from 0 to 24`,
      }),
    );
    // Set like an atlas index entry: number, name, dotted leader, local time.
    li.append(
      h("div", { class: "place-head" },
        h("span", { class: "place-no", "aria-hidden": true, text: String(i + 1).padStart(2, "0") }),
        h("div", { class: "place-name" },
          h("strong", { text: city }),
          " ",
          h("span", { class: "muted", text: `${p.zone} · ${utcLabel(p.zone, Date.now())}` }),
        ),
        h("span", { class: "leader", "aria-hidden": true }),
        h("div", { class: "place-now muted", "data-now-zone": p.zone }),
        i === 0 ? h("span", { class: "tag ref-tag" }, icon("ref"), "Reference: dates and the timeline use this place") : null,
      ),
      h("div", { class: "hours" }, fieldStart, fieldEnd,
        h("p", { class: "field-error", role: "alert", "data-error-for": p.id })),
      h("div", { class: "place-actions" },
        i > 0 ? h("button", { type: "button", class: "btn ghost", "data-act": "ref", "data-id": p.id, "aria-label": `Make ${city} the reference place` }, icon("ref"), "Make reference") : null,
        h("button", { type: "button", class: "btn ghost danger", "data-act": "remove", "data-id": p.id, "aria-label": `Remove ${city}` }, icon("remove"), "Remove"),
      ),
    );
    list.append(li);
  });
  $("places-empty").hidden = S.places.length > 0;
  $("places-count").textContent = S.places.length ? `${S.places.length} of ${MAX_PLACES}` : "";
}

/** @param {string} zone */
function addPlace(zone) {
  if (S.places.length >= MAX_PLACES) {
    flash(`Up to ${MAX_PLACES} places fit on one timeline. Remove one to add another.`, "error");
    return false;
  }
  if (S.places.some((p) => p.zone === zone)) {
    flash(`${cityName(zone)} is already on the list.`, "error");
    return false;
  }
  S.places.push({ id: newId(), zone, startHour: 9, endHour: 17 });
  flash(`Added ${cityName(zone)}.`);
  commit();
  return true;
}

/** @param {Event} e */
function onPlacesChange(e) {
  const input = /** @type {HTMLInputElement} */ (e.target);
  const field = input.dataset.field;
  if (!field) return;
  const place = S.places.find((p) => p.id === input.dataset.id);
  if (!place) return;
  const city = cityName(place.zone);
  const err = document.querySelector(`[data-error-for="${place.id}"]`);
  const v = Number(input.value);
  const whole = Number.isFinite(v) && (v * 2) % 1 === 0;
  let message = "";
  if (input.value === "" || !whole || v < 0 || v > 24) {
    message = "Enter a whole or half hour from 0 to 24, such as 9 or 8.5.";
  } else {
    const start = field === "start" ? v : place.startHour;
    const end = field === "end" ? v : place.endHour;
    if (start >= end) message = `The day must end after it starts for ${city}. Use 0 to 24 for a full day.`;
    else {
      place.startHour = start;
      place.endHour = end;
      flash(`Updated ${city}'s working hours.`);
      commit();
      return;
    }
  }
  if (err) err.textContent = message;
  input.setAttribute("aria-invalid", "true");
}

/** @param {Event} e */
function onPlacesClick(e) {
  const btn = /** @type {HTMLElement | null} */ ((/** @type {HTMLElement} */ (e.target)).closest("button[data-act]"));
  if (!btn) return;
  const idx = S.places.findIndex((p) => p.id === btn.dataset.id);
  if (idx < 0) return;
  const place = S.places[idx];
  if (btn.dataset.act === "ref") {
    S.places.splice(idx, 1);
    S.places.unshift(place);
    flash(`${cityName(place.zone)} is now the reference place. Dates and the timeline follow it.`);
  } else if (btn.dataset.act === "remove") {
    S.places.splice(idx, 1);
    flash(`Removed ${cityName(place.zone)}.`);
  }
  commit();
}

// ---- Zone search (combobox) -------------------------------------------

function renderZoneResults() {
  const input = $("zone-search");
  const ul = $("zone-results");
  const q = input.value;
  zoneMatches = searchZones(zones, q);
  if (activeMatch >= zoneMatches.length) activeMatch = zoneMatches.length - 1;
  ul.replaceChildren(...zoneMatches.map((z, i) => {
    const opt = h("li", { role: "option", id: `zone-opt-${i}`, class: "zone-option", "data-zone": z, "aria-selected": i === activeMatch });
    opt.append(h("span", { text: cityName(z) }), " ", h("span", { class: "muted", text: `${z} · ${utcLabel(z, Date.now())}` }));
    return opt;
  }));
  ul.hidden = q.trim() === "";
  input.setAttribute("aria-expanded", String(!ul.hidden && zoneMatches.length > 0));
  if (activeMatch >= 0 && zoneMatches.length) input.setAttribute("aria-activedescendant", `zone-opt-${activeMatch}`);
  else input.removeAttribute("aria-activedescendant");
  $("zone-hint").textContent =
    q.trim() === ""
      ? `${zones.length} time zones. Type a city or region, such as Tokyo or Lisbon.`
      : zoneMatches.length === 0
        ? `No time zone matches "${q.trim()}". Try a city name, such as Tokyo.`
        : `${zoneMatches.length} match${zoneMatches.length === 1 ? "" : "es"}. Use the arrow keys and Enter, or click one.`;
}

/** @param {KeyboardEvent} e */
function onSearchKey(e) {
  if (e.key === "ArrowDown") {
    e.preventDefault();
    activeMatch = Math.min(activeMatch + 1, zoneMatches.length - 1);
    renderZoneResults();
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    activeMatch = Math.max(activeMatch - 1, 0);
    renderZoneResults();
  } else if (e.key === "Enter") {
    e.preventDefault();
    const pick = zoneMatches[activeMatch >= 0 ? activeMatch : 0];
    if (pick) choose(pick);
  } else if (e.key === "Escape") {
    $("zone-search").value = "";
    activeMatch = -1;
    renderZoneResults();
  }
}

/** @param {string} zone */
function choose(zone) {
  $("zone-search").value = "";
  activeMatch = -1;
  addPlace(zone);
  renderZoneResults();
  $("zone-search").focus();
}

// ---- When: date, length, daylight-saving warnings ----------------------

function renderWhen() {
  const ref = S.places[0];
  $("date-label").textContent = ref ? `Meeting date, in ${cityName(ref.zone)} time` : "Meeting date";
  $("date").value = S.date;
  $("duration").value = String(S.durationMin);
  /** @type {string[]} */
  const warnings = [];
  if (ref) {
    const hours = dayWindow(ref.zone, S.date).lengthMs / HOUR;
    if (hours !== 24) {
      warnings.push(`${cityName(ref.zone)} has a ${hours}-hour day on this date because its clocks change. The timeline uses real elapsed time, so it is ${hours} hours long.`);
    }
    for (const zone of [...new Set(S.places.map((p) => p.zone))]) {
      for (const c of offsetChangesOn(zone, S.date)) {
        const shift = c.after > c.before ? "springs forward, so one hour is skipped" : "falls back, so one hour happens twice";
        warnings.push(
          `Daylight saving: ${cityName(zone)}'s clocks change on this date, at about ${formatClock(zone, c.at, S.clock)} local time, from ${formatOffset(c.before)} to ${formatOffset(c.after)}. It ${shift}. Times after the change move by an hour.`,
        );
      }
    }
  }
  const ul = $("warnings");
  ul.replaceChildren(...warnings.map((w) => h("li", { class: "warn", text: w })));
  ul.hidden = warnings.length === 0;
}

/** @param {Event} e */
function onDateChange(e) {
  const value = /** @type {HTMLInputElement} */ (e.target).value;
  if (!parseDate(value)) {
    flash("Pick a real date, such as the 8th of December 2026.", "error");
    $("date").value = S.date;
    return;
  }
  S.date = value;
  flash("");
  commit();
}

// ---- The timeline ------------------------------------------------------

/** @param {Day} day @param {number} startStep @param {number} endStep */
function fraction(day, startStep, endStep) {
  return { l: startStep / day.steps, w: (endStep - startStep) / day.steps };
}

/**
 * @param {HTMLElement} parent
 * @param {string} cls
 * @param {{ from: number, to: number }[]} segs
 * @param {Day} day
 */
function bandsInto(parent, cls, segs, day) {
  segs.forEach((seg, i) => {
    const f = fraction(day, seg.from, seg.to);
    const band = h("div", { class: cls });
    band.style.setProperty("--l", String(f.l));
    band.style.setProperty("--w", String(f.w));
    band.style.setProperty("--i", String(i));
    parent.append(band);
  });
}

function renderChart() {
  const chart = $("chart");
  const day = current.day;
  $("chart-empty").hidden = S.places.length > 0;
  $("chart-legend").hidden = S.places.length === 0;
  chart.hidden = S.places.length === 0 || !day;
  $("shared-line").hidden = S.places.length === 0 || !day;
  if (!day || S.places.length === 0) {
    chart.replaceChildren();
    return;
  }

  const ref = S.places[0].zone;
  const shared = sharedMinutes(day) / 60;
  countTo($("shared-hours"), shared, (n) => n.toFixed(1));
  $("shared-text").textContent =
    shared > 0
      ? "of working time is shared by everyone on this date."
      : S.places.length < 2
        ? "Add a second place to find shared time."
        : "No working hours overlap on this date. Try another date, or change the working hours.";

  // Milestone: the first time this date has shared hours.
  if (lastShared === 0 && shared > 0) {
    const r = $("shared-hours").getBoundingClientRect();
    burst($("fx"), r.left + r.width / 2, r.top + r.height / 2, sparkColors());
    if (S.sound) chime();
  }
  lastShared = shared;

  // Hour ticks, every three hours on the reference clock (every six on narrow
  // screens), and the longitude
  // bands behind the rows: odd hours shaded, a stronger meridian every six.
  const ticks = [];
  /** @type {{ x: number, hour: number }[]} */
  const hours = [];
  for (let k = 0; k < day.steps; k++) {
    const lp = localParts(ref, day.start + k * 15 * MIN);
    if (lp.minute !== 0) continue;
    hours.push({ x: k / day.steps, hour: lp.hour });
    if (lp.hour % 3 === 0) {
      const tick = h("span", { class: lp.hour % 6 === 0 ? "tick" : "tick minor", text: hourText(lp.hour, S.clock) });
      tick.style.setProperty("--x", String(k / day.steps));
      ticks.push(tick);
    }
  }
  const lon = h("div", { class: "lon-layer", "aria-hidden": true });
  hours.forEach((mark, j) => {
    const next = hours[j + 1]?.x ?? 1;
    if (mark.hour % 2 === 1) {
      const stripe = h("span", { class: "lon" });
      stripe.style.setProperty("--l", String(mark.x));
      stripe.style.setProperty("--w", String(next - mark.x));
      lon.append(stripe);
    }
    if (mark.hour % 6 === 0 && mark.x > 0) {
      const line = h("span", { class: "mer" });
      line.style.setProperty("--x", String(mark.x));
      lon.append(line);
    }
  });

  const axis = h("div", { class: "axis", "aria-hidden": true },
    h("div", { class: "row-label" }),
    h("div", { class: "axis-track" }, ...ticks),
  );

  const rows = h("div", { class: "rows" }, lon);
  S.places.forEach((p, i) => {
    const row = h("div", { class: "row" },
      h("div", { class: "row-label" },
        h("strong", { text: cityName(p.zone) }),
        h("span", { class: "muted small", text: `${hourText(p.startHour, S.clock)} to ${hourText(p.endHour, S.clock)}` }),
      ),
      h("div", { class: "track", role: "img", "aria-label": `${cityName(p.zone)} working hours on this date: ${hourText(p.startHour, S.clock)} to ${hourText(p.endHour, S.clock)}` }),
    );
    bandsInto(row.querySelector(".track"), "band", runs(day.inHours[i]), day);
    row.style.setProperty("--i", String(i));
    rows.append(row);
  });
  const everyoneRow = h("div", { class: "row everyone-row" },
    h("div", { class: "row-label" }, h("strong", { text: "Everyone" }), h("span", { class: "muted small", text: "all places in hours" })),
    h("div", { class: "track" }),
  );
  bandsInto(everyoneRow.querySelector(".track"), "band shared-band", runs(day.everyone), day);
  rows.append(everyoneRow);

  // One layer over all rows: the shared band, the picked slot and the now line.
  const overlay = h("div", { class: "overlay", "aria-hidden": true });
  bandsInto(overlay, "shared", runs(day.everyone), day);
  if (current.selected) {
    const f = fraction(day, current.selected.startStep, current.selected.startStep + S.durationMin / 15);
    const pick = h("div", { class: "pick", id: "pick" });
    pick.style.setProperty("--l", String(f.l));
    pick.style.setProperty("--w", String(f.w));
    overlay.append(pick);
  }
  overlay.append(h("div", { class: "now", id: "now-line", hidden: true }, h("span", { class: "now-tag", text: "now" })));
  rows.append(overlay);

  chart.replaceChildren(axis, rows);
}

// ---- Best slots --------------------------------------------------------

function renderSlots() {
  const list = $("slots");
  const { ranked, selected } = current;
  const people = S.places.length;
  list.replaceChildren();
  let message = "";
  if (people === 0) message = "Add places above to see the best times.";
  else if (people === 1) message = "Add a second place to compare meeting times.";
  else if (ranked.length === 0) message = "This day is too short for a meeting of this length. Pick a shorter length or another date.";
  $("slots-empty").hidden = message === "";
  $("slots-empty").textContent = message;
  $("slots-note").hidden = !(ranked.length && !ranked[0].everyone);
  if (ranked.length && !ranked[0].everyone) {
    $("slots-note").textContent = "No time fits everyone on this date. These are the closest, ranked by how many people are in their hours.";
  }
  ranked.forEach((s, i) => list.append(slotItem(s, i, s === selected)));
}

/**
 * @param {Slot} s
 * @param {number} i
 * @param {boolean} selected
 */
function slotItem(s, i, selected) {
  const ref = S.places[0].zone;
  const when = `${formatDay(ref, s.startMs)}, ${formatClock(ref, s.startMs, S.clock)} to ${formatClock(ref, s.endMs, S.clock)} (${cityName(ref)} time)`;
  const verdict = s.everyone ? "Everyone is in working hours" : `${s.inside} of ${S.places.length} people in working hours`;
  const btn = h("button", { type: "button", class: "slot", "aria-pressed": selected, "data-start": String(s.startMs) },
    h("span", { class: "slot-rank", text: String(i + 1), "aria-hidden": true }),
    h("span", { class: "slot-body" },
      h("span", { class: "slot-when", text: when }),
      h("span", { class: "slot-tags" },
        h("span", { class: s.everyone ? "tag ok" : "tag warn", text: verdict }),
        selected ? h("span", { class: "tag", text: "Selected" }) : null,
      ),
      h("ul", { class: "slot-people" }, ...S.places.map((p, pi) => {
        const pp = s.perPlace[pi];
        return h("li", {},
          h("span", { text: cityName(p.zone) }), " ",
          h("span", { text: `${formatClock(p.zone, s.startMs, S.clock)} to ${formatClock(p.zone, s.endMs, S.clock)}` }), " ",
          h("span", { class: pp.inside ? "tag ok" : "tag warn", text: pp.inside ? "in hours" : `${pp.outsideMin} min outside hours` }),
        );
      })),
    ),
  );
  const li = h("li", { class: "slot-item" }, btn);
  li.style.setProperty("--i", String(i));
  return li;
}

/** @param {Event} e */
function onSlotsClick(e) {
  const btn = /** @type {HTMLElement | null} */ ((/** @type {HTMLElement} */ (e.target)).closest("button.slot"));
  if (!btn) return;
  selectedStart = Number(btn.dataset.start);
  current.selected = current.ranked.find((s) => s.startMs === selectedStart) ?? null;
  for (const b of document.querySelectorAll("button.slot")) {
    b.setAttribute("aria-pressed", String(b === btn));
  }
  const pick = document.getElementById("pick");
  const day = current.day;
  if (pick && day && current.selected) {
    const f = fraction(day, current.selected.startStep, current.selected.startStep + S.durationMin / 15);
    pick.style.setProperty("--l", String(f.l));
    pick.style.setProperty("--w", String(f.w));
  }
  renderShare();
}

// ---- Share: invite text and calendar file -----------------------------

/** @param {Slot} s */
function inviteFor(s) {
  return buildInvite({
    title: S.title,
    startMs: s.startMs,
    endMs: s.endMs,
    zones: S.places.map((p) => p.zone),
    clock: S.clock,
    durationMin: S.durationMin,
  });
}

/** @param {Slot} s */
function icsFor(s) {
  const zones = S.places.map((p) => p.zone);
  return buildIcs({
    uid: meetingUid(s.startMs, zones, S.durationMin),
    title: S.title.trim() || "Meeting",
    description: inviteFor(s),
    startMs: s.startMs,
    endMs: s.endMs,
    stampMs: Date.now(),
    organizerZone: zones[0],
  });
}

function renderShare() {
  const sel = current.selected;
  const invite = $("invite");
  const ok = Boolean(sel);
  $("copy").disabled = !ok;
  $("ics").disabled = !ok;
  if (sel) {
    invite.value = inviteFor(sel);
    $("ics-preview").textContent = icsFor(sel);
  } else {
    invite.value = S.places.length < 2
      ? "Add two or more places, and a meeting time will appear here to copy or save."
      : "No meeting time is selected yet.";
    $("ics-preview").textContent = "";
  }
  $("share-when").textContent = sel ? `Shared time: ${formatDay(S.places[0].zone, sel.startMs)}, ${formatClock(S.places[0].zone, sel.startMs, S.clock)} (${cityName(S.places[0].zone)} time).` : "";
}

/** @param {HTMLElement} el */
function celebrate(el) {
  const r = el.getBoundingClientRect();
  burst($("fx"), r.left + r.width / 2, r.top + r.height / 2, sparkColors());
  if (S.sound) chime();
  el.classList.add("done");
  setTimeout(() => el.classList.remove("done"), 1600);
}

async function copyInvite() {
  const text = $("invite").value;
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch {
    const ta = $("invite");
    ta.focus();
    ta.select();
    ok = document.execCommand("copy");
  }
  if (ok) {
    $("share-status").textContent = "Copied. Paste it into an email or a chat.";
    celebrate($("copy"));
  } else {
    $("share-status").textContent = "The browser blocked copying. The text is selected, so press Ctrl+C (Cmd+C on a Mac).";
  }
}

function downloadIcs() {
  const sel = current.selected;
  if (!sel) return;
  const blob = new Blob([icsFor(sel)], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const slug = (S.title.trim() || "meeting").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "meeting";
  const a = h("a", { href: url, download: `${slug}-${formatDayKey(sel.startMs)}.ics` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  $("share-status").textContent = "Calendar file saved. Open it to add the meeting to your calendar.";
  celebrate($("ics"));
}

/** Reference-zone calendar date of a slot, as YYYYMMDD. @param {number} ms */
function formatDayKey(ms) {
  const p = localParts(S.places[0].zone, ms);
  return `${p.year}${String(p.month).padStart(2, "0")}${String(p.day).padStart(2, "0")}`;
}

// ---- Now marker and live clocks ---------------------------------------

function updateNow() {
  const now = Date.now();
  const day = current.day;
  const line = document.getElementById("now-line");
  if (line && day) {
    const f = (now - day.start) / day.lengthMs;
    const inside = f >= 0 && f <= 1;
    line.hidden = !inside;
    line.style.setProperty("--x", String(Math.min(1, Math.max(0, f))));
  }
  for (const el of document.querySelectorAll("[data-now-zone]")) {
    const zone = /** @type {HTMLElement} */ (el).dataset.nowZone ?? "";
    el.textContent = `Now ${formatClock(zone, now, S.clock)}, ${formatDay(zone, now)}`;
  }
}

// ---- Events and start-up ----------------------------------------------

function wire() {
  $("zone-search").addEventListener("input", renderZoneResults);
  $("zone-search").addEventListener("keydown", onSearchKey);
  $("zone-search").addEventListener("focus", renderZoneResults);
  $("zone-results").addEventListener("click", (/** @type {Event} */ e) => {
    const opt = /** @type {HTMLElement | null} */ ((/** @type {HTMLElement} */ (e.target)).closest("[data-zone]"));
    if (opt?.dataset.zone) choose(opt.dataset.zone);
  });
  $("places").addEventListener("change", onPlacesChange);
  $("places").addEventListener("click", onPlacesClick);
  $("places-try").addEventListener("click", () => {
    addPlace("Europe/London");
    addPlace("America/New_York");
  });
  $("date").addEventListener("change", onDateChange);
  $("duration").addEventListener("change", (/** @type {Event} */ e) => {
    const v = Number(/** @type {HTMLSelectElement} */ (e.target).value);
    if (DURATIONS.includes(v)) {
      S.durationMin = v;
      commit();
    }
  });
  $("slots").addEventListener("click", onSlotsClick);
  $("title").addEventListener("input", (/** @type {Event} */ e) => {
    S.title = /** @type {HTMLInputElement} */ (e.target).value.slice(0, 120);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(S)); } catch { /* shown on the next full redraw */ }
    renderShare();
  });
  $("copy").addEventListener("click", copyInvite);
  $("ics").addEventListener("click", downloadIcs);
  $("clock").addEventListener("change", (/** @type {Event} */ e) => {
    S.clock = /** @type {HTMLSelectElement} */ (e.target).value === "24" ? "24" : "12";
    commit();
  });
  $("theme").addEventListener("change", (/** @type {Event} */ e) => {
    const v = /** @type {HTMLSelectElement} */ (e.target).value;
    S.theme = v === "light" || v === "dark" ? v : "system";
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(S)); } catch { /* ignored */ }
    applyTheme();
  });
  $("sound").addEventListener("click", () => {
    S.sound = !S.sound;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(S)); } catch { /* ignored */ }
    renderTop();
    if (S.sound) chime();
  });
  mq.addEventListener("change", () => {
    if (S.theme === "system") applyTheme();
  });
  setInterval(updateNow, 15_000);
}

function registerOffline() {
  if (!("serviceWorker" in navigator)) {
    $("offline-note").textContent = "This browser can't keep the app for offline use. It still works while the page is open.";
    return;
  }
  navigator.serviceWorker.register("sw.js").catch(() => {
    $("offline-note").textContent = "Offline use couldn't be set up. The app still works while this page is open.";
  });
}

function start() {
  const loaded = (() => {
    try {
      return migrate(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"));
    } catch {
      return { state: defaultState(), notice: "Saved settings could not be read, so the page started fresh." };
    }
  })();
  S = loaded.state;
  $("version").textContent = `Version ${APP_VERSION}`;
  $("date").min = "2000-01-01";
  $("date").max = "2100-12-31";
  $("zone-hint").textContent = `${zones.length} time zones. Type a city or region, such as Tokyo or Lisbon.`;
  wire();
  if (loaded.notice) flash(loaded.notice, "info");
  renderZoneResults();
  renderAll();
  applyTheme(false);
  registerOffline();
}

start();

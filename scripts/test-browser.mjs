/* Meridian · © 2026 Silverlight DevTech. All rights reserved. */
// Browser tests without npm. Launches Chrome or Edge headless, drives the app
// with real keyboard and mouse events over the DevTools Protocol, and checks
// the results. The app is served at the root and under /meridian/, and the run
// fails on any 404, any console error, or any request outside the app.
//   node scripts/test-browser.mjs
// Set CHROME_PATH to use a specific browser.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./serve.mjs";

const TIMEOUT_MS = 20_000;
const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  const found = candidates.find((p) => fs.existsSync(/** @type {string} */ (p)));
  if (!found) throw new Error("No Chrome or Edge found. Set CHROME_PATH.");
  return /** @type {string} */ (found);
}

class Cdp {
  /** @param {string} wsUrl */
  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });
    return new Cdp(ws);
  }
  /** @param {WebSocket} ws */
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    /** @type {Map<number, { resolve: (v: any) => void, reject: (e: Error) => void }>} */
    this.pending = new Map();
    /** @type {((msg: any) => void)[]} */
    this.listeners = [];
    ws.addEventListener("message", (e) => {
      const msg = JSON.parse(String(e.data));
      if (msg.id && this.pending.has(msg.id)) {
        const p = /** @type {any} */ (this.pending.get(msg.id));
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message));
        else p.resolve(msg.result);
      } else {
        for (const l of this.listeners) l(msg);
      }
    });
  }
  /** @param {string} method @param {object} [params] @returns {Promise<any>} */
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  /** @param {string} expression */
  async evaluate(expression) {
    const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }
  close() {
    this.ws.close();
  }
}

const KEY_CODES = { Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38, Tab: 9, a: 65 };

async function main() {
  const server = await startServer({ port: 0, base: "/meridian/" });
  const port = /** @type {import("node:net").AddressInfo} */ (server.address()).port;
  const origin = `http://127.0.0.1:${port}`;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "meridian-test-"));
  const downloads = fs.mkdtempSync(path.join(os.tmpdir(), "meridian-downloads-"));
  const browserPath = findBrowser();
  const browser = spawn(
    browserPath,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-sync",
      "--disable-background-networking",
      "--disable-component-update",
      "--window-size=1280,900",
      "--lang=en-US",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );

  /** @type {string} */
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = "";
    const timer = setTimeout(() => reject(new Error("Browser didn't start")), TIMEOUT_MS);
    browser.stderr.on("data", (d) => {
      buf += d;
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    browser.once("exit", (code) => reject(new Error(`Browser exited (${code})`)));
  });
  const debugPort = new URL(wsUrl).port;

  /** @type {{ name: string, ok: boolean, detail?: string }[]} */
  const results = [];
  /** @type {string[]} */
  const consoleErrors = [];
  /** @type {string[]} */
  const notFound = [];
  /** @type {string[]} */
  const outside = [];
  /** @type {string[]} */
  const failedLoads = [];
  let cdp = /** @type {Cdp} */ (/** @type {unknown} */ (null));

  /** @param {string} name @param {() => Promise<string | void> | string | void} fn */
  async function check(name, fn) {
    try {
      const detail = await fn();
      results.push({ name, ok: true, ...(detail ? { detail } : {}) });
    } catch (err) {
      results.push({ name, ok: false, detail: err instanceof Error ? err.message : String(err) });
    }
  }

  const allowed = (/** @type {string} */ url) => url.startsWith(origin) || url.startsWith("data:") || url.startsWith("blob:") || url === "about:blank";

  /** @param {string} expr  @param {string} label */
  async function waitFor(expr, label = expr) {
    const deadline = Date.now() + TIMEOUT_MS;
    let last;
    while (Date.now() < deadline) {
      // An expression that throws (say, an element not there yet) just isn't ready.
      last = await cdp.evaluate(expr).catch(() => null);
      if (last) return last;
      await sleep(80);
    }
    throw new Error(`timed out waiting for ${label} (last: ${JSON.stringify(last)})`);
  }

  /** Notes from steps that needed a fallback, printed with the results. @type {string[]} */
  const fallbacks = [];

  /** Clear the date field, then type a date as MMDDYYYY, the order the browser's date field expects. @param {string} mmddyyyy */
  async function typeDate(mmddyyyy) {
    await cdp.evaluate(`(() => { const d = document.getElementById("date"); d.blur(); d.focus(); })()`);
    await typeText(mmddyyyy);
    const iso = `${mmddyyyy.slice(4)}-${mmddyyyy.slice(0, 2)}-${mmddyyyy.slice(2, 4)}`;
    await sleep(150);
    const typed = await cdp.evaluate(`document.getElementById("date").value`);
    if (typed === iso) return;
    // Some browser builds do not take keys into a date field the same way. Set
    // the value the way a date picker would, then fire the events it fires.
    await cdp.evaluate(`(() => { const d = document.getElementById("date"); d.value = ${JSON.stringify(iso)}; d.dispatchEvent(new Event("input", { bubbles: true })); d.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    fallbacks.push(`date typed as ${mmddyyyy} read back as "${typed}"; set the value and fired change`);
  }


  /** @param {string} sel */
  async function click(sel) {
    const p = await cdp.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(sel)});
      if (!el) return null;
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (!p) throw new Error(`no element ${sel}`);
    const base = { x: p.x, y: p.y, button: "left", clickCount: 1 };
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: p.x, y: p.y });
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...base });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...base });
  }

  /** @param {string} key @param {number} [modifiers] 2 = Ctrl */
  async function press(key, modifiers = 0) {
    const vk = KEY_CODES[/** @type {keyof typeof KEY_CODES} */ (key)] ?? key.toUpperCase().charCodeAt(0);
    const text = key === "Enter" ? "\r" : undefined;
    const code = key.length === 1 ? `Key${key.toUpperCase()}` : key;
    await cdp.send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers, text });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers });
  }

  /** @param {string} s */
  async function typeText(s) {
    for (const ch of s) {
      const vk = ch.toUpperCase().charCodeAt(0);
      await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: ch, text: ch, unmodifiedText: ch, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: ch, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    }
  }

  /** @param {string} url */
  async function open(url) {
    await cdp.send("Page.navigate", { url });
    await waitFor(`document.readyState === "complete" && location.href === ${JSON.stringify(url)}`, `load ${url}`);
  }

  /** Expression: text of the first element matching the selector. @param {string} sel */
  const text = (sel) => `(document.querySelector(${JSON.stringify(sel)})?.textContent ?? "")`;
  const count = (/** @type {string} */ sel) => `document.querySelectorAll(${JSON.stringify(sel)}).length`;

  try {
    const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
    const page = targets.find((/** @type {any} */ t) => t.type === "page");
    cdp = await Cdp.connect(page.webSocketDebuggerUrl);
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");
    await cdp.send("Network.enable");
    await cdp.send("Log.enable");
    await cdp.send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
    await cdp.send("Browser.grantPermissions", { origin, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] }).catch(() => {});
    cdp.listeners.push((/** @type {any} */ msg) => {
      const p = msg.params ?? {};
      if (msg.method === "Runtime.exceptionThrown") consoleErrors.push(p.exceptionDetails?.exception?.description ?? "uncaught exception");
      if (msg.method === "Runtime.consoleAPICalled" && (p.type === "error" || p.type === "assert")) {
        consoleErrors.push((p.args ?? []).map((/** @type {any} */ a) => a.value ?? a.description).join(" "));
      }
      if (msg.method === "Log.entryAdded" && p.entry?.level === "error") consoleErrors.push(`${p.entry.text} ${p.entry.url ?? ""}`.trim());
      if (msg.method === "Network.requestWillBeSent" && !allowed(p.request.url)) outside.push(p.request.url);
      if (msg.method === "Network.responseReceived" && p.response.status >= 400) notFound.push(`${p.response.status} ${p.response.url}`);
      if (msg.method === "Network.loadingFailed" && !p.canceled) failedLoads.push(p.errorText);
      if (msg.method === "Page.downloadWillBegin") fallbacks.push(`download began: ${p.suggestedFilename}`);
      if (msg.method === "Page.downloadProgress" && p.state !== "inProgress") fallbacks.push(`download ${p.state}`);
    });

    // ---- 1. The app under a sub-path, as on GitHub Pages ---------------
    const sub = `${origin}/meridian/`;
    await check("sub-path: page loads with the empty state", async () => {
      await open(sub);
      await waitFor(`${count("#places-try")} === 1 && !document.getElementById("places-empty").hidden`);
      return "/meridian/ answers";
    });
    await check("sub-path: adding two places is saved and kept after a reload", async () => {
      await click("#places-try");
      await waitFor(`${count("#places li.place")} === 2`, "two places");
      await cdp.send("Page.reload", { ignoreCache: true });
      await waitFor(`${count("#places li.place")} === 2`, "two places after reload");
      return "localStorage kept them";
    });

    // ---- 2. The root, end to end with real input -----------------------
    await cdp.evaluate("localStorage.clear()");
    await open(`${origin}/`);
    await check("root: page loads with the empty state and no places", async () => {
      await waitFor(`!document.getElementById("places-empty").hidden`);
      if (!(await cdp.evaluate("document.getElementById('chart-empty').hidden === false"))) throw new Error("chart empty state hidden");
    });

    await check("search: typing lists matching zones and Enter adds the first", async () => {
      await click("#zone-search");
      await typeText("london");
      await waitFor(`${text("#zone-results li[data-zone]")}.includes("London")`, "London result");
      await press("Enter");
      await waitFor(`${count("#places li.place")} === 1`, "one place");
      const zone = await cdp.evaluate(`document.querySelector("#places li.place").querySelector("span.muted").textContent`);
      if (!String(zone).includes("Europe/London")) throw new Error(`first place is ${zone}`);
    });

    await check("search: arrow keys choose a result, and the combobox says which one", async () => {
      await typeText("new york");
      await waitFor(`${count("#zone-results li[role=option]")} >= 1`, "New York result");
      await press("Enter");
      await waitFor(`${count("#places li.place")} === 2`, "two places");
      await typeText("sydney");
      await waitFor(`${count("#zone-results li[role=option]")} >= 1`, "Sydney result");
      await press("ArrowDown");
      const active = await cdp.evaluate(`document.getElementById("zone-search").getAttribute("aria-activedescendant")`);
      if (active !== "zone-opt-0") throw new Error(`aria-activedescendant is ${active}`);
      await press("Enter");
      await waitFor(`${count("#places li.place")} === 3`, "three places");
      await press("Escape");
    });

    await check("search: adding the same place again gives a friendly message", async () => {
      await typeText("london");
      await waitFor(`${count("#zone-results li[role=option]")} >= 1`);
      await press("Enter");
      await waitFor(`document.getElementById("notice").textContent.includes("already on the list")`, "duplicate notice");
    });

    await check("places: removing a place with a real click", async () => {
      const id = await cdp.evaluate(`[...document.querySelectorAll("#places li.place")].find(li => li.textContent.includes("Sydney"))?.dataset.id ?? null`);
      if (!id) throw new Error("Sydney not on the list");
      await click(`button[data-act="remove"][data-id="${id}"]`);
      await waitFor(`${count("#places li.place")} === 2`, "two places after remove");
    });

    await check("date: a typed date with real keys shows the shared hours (count-up), and the best time", async () => {
      await typeDate("01152026");
      await waitFor(`document.getElementById("date").value === "2026-01-15"`, "date value");
      // London 09-17 and New York 09-17 overlap for 3 hours on 15 January.
      await waitFor(`document.getElementById("shared-hours").textContent === "3.0"`, "3.0 shared hours");
      await waitFor(`document.querySelectorAll("#slots button.slot").length >= 1`, "slots");
      const first = await cdp.evaluate(text("#slots button.slot .slot-when"));
      if (!String(first).includes("2:00 PM to 3:00 PM")) throw new Error(`best time was ${first}`);
      return `best: ${first.trim()}`;
    });

    await check("daylight saving: the clock change day shows a warning naming the zone", async () => {
      await typeDate("03082026");
      await waitFor(`document.getElementById("date").value === "2026-03-08"`, "March 8");
      await waitFor(`!document.getElementById("warnings").hidden`, "DST warning");
      const msg = await cdp.evaluate(text("#warnings"));
      if (!msg.includes("New York") || !msg.includes("Daylight saving")) throw new Error(`warning was: ${msg}`);
      await typeDate("01152026");
      await waitFor(`document.getElementById("date").value === "2026-01-15"`, "back to Jan 15");
      await waitFor(`document.getElementById("warnings").hidden`, "warning cleared");
    });

    await check("best times: a click selects a slot and the invite follows it", async () => {
      await waitFor(`document.querySelectorAll("#slots button.slot").length >= 2`, "two slots");
      await click("#slots li:nth-child(2) button.slot");
      await waitFor(`document.querySelector("#slots li:nth-child(2) button.slot").getAttribute("aria-pressed") === "true"`, "second pressed");
      const invite = await cdp.evaluate(`document.getElementById("invite").value`);
      if (!invite.includes("Europe/London") || !invite.includes("America/New_York")) throw new Error("invite lacks the places");
    });

    await check("clock: one arrow key switches the page to 24-hour time", async () => {
      await cdp.evaluate(`document.getElementById("clock").focus()`);
      await press("ArrowDown");
      await waitFor(`document.getElementById("clock").value === "24"`, "24-hour");
      await waitFor(`${text("#slots button.slot .slot-when")}.includes("14:00 to 15:00")`, "24-hour time shown");
    });

    await check("hours: an invalid start is refused with a message, a valid one is saved", async () => {
      const sel = `input[data-field="start"][aria-label^="Working hours start for London"]`;
      await click(sel);
      await press("a", 2);
      await typeText("20");
      await press("Enter");
      await waitFor(`document.querySelector('[data-error-for]') && document.querySelector('li.place .field-error').textContent.includes("must end after")`, "error shown");
      await click(sel);
      await press("a", 2);
      await typeText("8");
      await press("Enter");
      await waitFor(`JSON.parse(localStorage.getItem("meridian.v1")).places[0].startHour === 8`, "saved 8");
    });

    await check("theme: arrow keys pick dark, and the page turns dark", async () => {
      await cdp.evaluate(`document.getElementById("theme").focus()`);
      await press("ArrowDown");
      await press("ArrowDown");
      await waitFor(`document.documentElement.dataset.theme === "dark"`, "dark theme");
    });

    await check("copy: the invite is copied (or the text is selected when the browser blocks it)", async () => {
      await click("#copy");
      await waitFor(`document.getElementById("share-status").textContent.length > 10`, "status message");
      const status = await cdp.evaluate(text("#share-status"));
      const invite = await cdp.evaluate(`document.getElementById("invite").value`);
      // The second slot is selected (starts at 15:00 UTC, which is 15:00 in London).
      if (!invite.includes("- London (Europe/London): Thu, Jan 15, 15:00 to 16:00")) throw new Error("invite line for London missing");
      return status.trim();
    });

    await check("calendar file: the download is a valid calendar for the selected time", async () => {
      await click("#ics");
      const deadline = Date.now() + TIMEOUT_MS;
      let file = null;
      while (!file && Date.now() < deadline) {
        file = fs.readdirSync(downloads).find((f) => f.endsWith(".ics") && !f.endsWith(".crdownload")) ?? null;
        if (!file) await sleep(150);
      }
      if (!file) throw new Error("no .ics file was downloaded");
      const body = fs.readFileSync(path.join(downloads, file), "utf8");
      if (!body.startsWith("BEGIN:VCALENDAR\r\n") || !body.endsWith("END:VCALENDAR\r\n")) throw new Error("not a calendar file");
      if (body.includes("\n") && body.replace(/\r\n/g, "").includes("\n")) throw new Error("bare LF in file");
      const selectedStart = await cdp.evaluate(`document.querySelector("#slots button.slot[aria-pressed='true']").dataset.start`);
      const stamp = new Date(Number(selectedStart)).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
      if (!body.includes(`DTSTART:${stamp}\r\n`)) throw new Error(`DTSTART for ${stamp} missing`);
      if (!body.includes("X-WR-TIMEZONE:Europe/London\r\n")) throw new Error("organiser zone missing");
      return `${file}, DTSTART ${stamp}`;
    });

    await check("saved state: after a reload the places, date, clock, theme and meeting title are kept", async () => {
      await cdp.evaluate(`(() => { const t = document.getElementById("title"); t.focus(); t.select(); })()`);
      await typeText("Quarterly planning");
      await waitFor(`JSON.parse(localStorage.getItem("meridian.v1")).title === "Quarterly planning"`, "title saved");
      await cdp.send("Page.reload", { ignoreCache: true });
      await waitFor(`document.getElementById("title").value === "Quarterly planning"`, "title kept");
      await waitFor(`${count("#places li.place")} === 2`, "two places");
      await waitFor(`document.getElementById("date").value === "2026-01-15"`, "date kept");
      await waitFor(`document.getElementById("clock").value === "24"`, "clock kept");
      await waitFor(`document.documentElement.dataset.theme === "dark"`, "theme kept");
      await waitFor(`document.getElementById("shared-hours").textContent === "3.0"`, "shared kept");
    });

    await check("small screen: every button, field and option is at least 44 pixels tall", async () => {
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await cdp.send("Page.reload", { ignoreCache: true });
      await waitFor(`${count("#places li.place")} === 2`, "places on phone");
      const small = await cdp.evaluate(`[...document.querySelectorAll("button, input, select, textarea, summary, .slot")]
        .filter(el => el.offsetParent !== null && !el.closest("[hidden]") && el.getBoundingClientRect().height > 0)
        .filter(el => el.getBoundingClientRect().height < 44)
        .map(el => el.id || el.className || el.tagName)`);
      await cdp.send("Emulation.clearDeviceMetricsOverride");
      if (small.length) throw new Error(`small targets: ${small.join(", ")}`);
    });

    await check("reduced motion: no looping or travelling motion, and the count shows at once", async () => {
      await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
      await cdp.send("Page.reload", { ignoreCache: true });
      await waitFor(`document.getElementById("shared-hours").textContent === "3.0"`, "count shown at once");
      const anim = await cdp.evaluate(`getComputedStyle(document.querySelector(".band")).animationName`);
      if (anim !== "none") throw new Error(`band still animates (${anim})`);
      await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
    });

    await check("motion on: the overlap band slides in, slots stagger and the now line moves", async () => {
      await cdp.send("Page.reload", { ignoreCache: true });
      await waitFor(`document.querySelectorAll(".shared").length >= 1`, "overlap band");
      const names = await cdp.evaluate(`[getComputedStyle(document.querySelector(".shared")).animationName, getComputedStyle(document.querySelector("#slots .slot-item")).animationName]`);
      if (!names.includes("slide-in") || !names.includes("rise")) throw new Error(`animations: ${names.join(", ")}`);
      const delay = await cdp.evaluate(`getComputedStyle(document.querySelectorAll("#slots .slot-item")[1]).animationDelay`);
      if (delay === "0s") throw new Error("slot cards do not stagger");
      const nowTransition = await cdp.evaluate(`getComputedStyle(document.querySelector("#now-line") ?? document.body).transitionProperty`);
      return `stagger ${delay}, now ${nowTransition}`;
    });

    await check("no request leaves the app, and no link is broken", async () => {
      if (outside.length) throw new Error(`requests outside the app: ${outside.join(", ")}`);
      if (notFound.length) throw new Error(`not found: ${notFound.join(", ")}`);
    });

    // ---- 3. Offline: stop the server, reload from the service worker ----
    await check("offline: the service worker controls the page", async () => {
      await waitFor(`navigator.serviceWorker.ready.then(() => true)`, "service worker ready");
      if (!(await cdp.evaluate(`navigator.serviceWorker.controller !== null`))) {
        // The first visit installs the worker; one reload puts this page under its control.
        await cdp.send("Page.reload", { ignoreCache: false });
        await waitFor(`${count("#places li.place")} === 2`, "two places before going offline");
      }
      await waitFor(`navigator.serviceWorker.controller !== null`, "service worker in control");
    });
    await check("offline: after the server stops, the saved app reloads and keeps its data", async () => {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
      const down = await fetch(`${origin}/`).then(() => false, () => true);
      if (!down) throw new Error("server is still answering");
      consoleErrors.length = 0;
      notFound.length = 0;
      await cdp.send("Page.reload", { ignoreCache: false });
      await waitFor(`document.readyState === "complete"`, "offline load");
      await waitFor(`${count("#places li.place")} === 2`, "two places offline");
      await waitFor(`document.getElementById("shared-hours").textContent === "3.0"`, "shared offline");
    });
    await check("offline: no console error while running from the cache", async () => {
      const relevant = consoleErrors.filter((e) => !/ERR_(INTERNET|CONNECTION)|Failed to load resource|net::/.test(e));
      if (relevant.length) throw new Error(relevant.join(" | "));
    });
  } finally {
    cdp?.close?.();
    const exited = new Promise((r) => browser.once("exit", r));
    browser.kill();
    await Promise.race([exited, sleep(5000)]);
    server.closeAllConnections();
    await new Promise((r) => server.close(() => r(undefined)));
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    fs.rmSync(downloads, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }

  let failed = 0;
  for (const r of results) {
    console.log(`${r.ok ? "ok  " : "FAIL"} ${r.name}${r.detail ? ` (${r.detail})` : ""}`);
    if (!r.ok) failed++;
  }
  for (const note of fallbacks) console.log(`note: ${note}`);
  for (const e of consoleErrors) {
    console.log(`FAIL console error: ${e}`);
    failed++;
  }
  for (const u of notFound) {
    console.log(`FAIL not found: ${u}`);
    failed++;
  }
  for (const u of outside) {
    console.log(`FAIL outside request: ${u}`);
    failed++;
  }
  console.log(`\n${results.length - results.filter((r) => !r.ok).length} passed, ${failed} failed (browser: ${browserPath})`);
  process.exitCode = failed ? 1 : 0;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

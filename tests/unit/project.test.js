/* Meridian · © 2026 Silverlight DevTech. All rights reserved. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { APP_VERSION } from "../../src/version.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

/** Every file under a folder, relative to the project root, skipping vendored and test-only folders. @param {string} dir */
function filesUnder(dir) {
  const out = [];
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(rel));
    else out.push(rel);
  }
  return out;
}

const pkg = JSON.parse(read("package.json"));

test("package.json has the agreed fields and no dependencies", () => {
  assert.equal(pkg.name, "meridian");
  assert.equal(pkg.private, true);
  assert.equal(pkg.type, "module");
  assert.equal(pkg.license, "UNLICENSED");
  assert.equal(pkg.author, "Silverlight DevTech");
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
  for (const s of ["serve", "test", "typecheck"]) assert.ok(pkg.scripts[s], `script ${s}`);
});

test("the app version, the service worker version and package.json are the same", () => {
  const sw = read("sw.js");
  const swVersion = /const VERSION = "([^"]+)"/.exec(sw)?.[1];
  assert.equal(APP_VERSION, pkg.version);
  assert.equal(swVersion, pkg.version);
});

test("CHANGELOG starts with the agreed heading and a dated entry for this version", () => {
  const lines = read("CHANGELOG.md").split(/\r?\n/);
  assert.equal(lines[0], "# Changelog");
  const m = /^## (\d+\.\d+\.\d+) — (\d{4}-\d{2}-\d{2})$/.exec(lines[2] ?? "");
  assert.ok(m, "second heading is '## x.y.z — YYYY-MM-DD'");
  assert.equal(m[1], pkg.version);
});

test("every first-party source file has the copyright header on its first line", () => {
  const files = [
    "index.html", "sw.js", "icon.svg", "src/styles.css",
    ...filesUnder("src").filter((f) => /\.(js|css|html|svg)$/.test(f)),
    ...filesUnder("scripts").filter((f) => /\.(mjs|js|ps1)$/.test(f)),
    ...filesUnder("tests").filter((f) => f.endsWith(".js")),
  ];
  const header = "Meridian · © 2026 Silverlight DevTech. All rights reserved.";
  for (const f of files) {
    assert.ok(read(f).split(/\r?\n/)[0].includes(header), `${f} starts with the header`);
  }
  // Launchers may start with a shebang or an @echo line, so the header can sit on line 2.
  for (const f of ["start.cmd", "start.command"]) {
    assert.ok(read(f).split(/\r?\n/).slice(0, 2).some((l) => l.includes(header)), `${f} has the header near the top`);
  }
});

test("every URL is relative, so the app works under a sub-path such as /meridian/", () => {
  const checked = [
    "index.html", "sw.js", "manifest.webmanifest", "src/styles.css",
    ...filesUnder("src").filter((f) => f.endsWith(".js")),
  ];
  const absolute = /(?:href|src)\s*=\s*["']\/(?!\/)|from\s+["']\/(?!\/)|import\(\s*["']\/(?!\/)|url\(\s*["']?\/(?!\/)|register\(\s*["']\/|"start_url"\s*:\s*"\/|"scope"\s*:\s*"\/|"src"\s*:\s*"\/(?!\/)/;
  for (const f of checked) assert.doesNotMatch(read(f), absolute, `${f} has a root-relative URL`);
  const manifest = JSON.parse(read("manifest.webmanifest"));
  assert.equal(manifest.start_url, "./");
  assert.equal(manifest.scope, "./");
  assert.ok(manifest.icons.some((i) => i.src === "icon.svg" && i.sizes === "any"));
  assert.equal(fs.existsSync(path.join(ROOT, ".nojekyll")), true);
  assert.equal(fs.statSync(path.join(ROOT, ".nojekyll")).size, 0);
  assert.match(read("README.md"), /^Use it online: https:\/\/lance6x5\.github\.io\/meridian\/$/m);
});

test("the page sets a strict content security policy and has no inline script or style", () => {
  const html = read("index.html");
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? "";
  for (const d of ["default-src 'self'", "img-src 'self' blob: data:", "style-src 'self'", "script-src 'self'", "connect-src 'self'", "worker-src 'self'", "object-src 'none'", "base-uri 'self'"]) {
    assert.ok(csp.includes(d), `CSP has ${d}`);
  }
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
  assert.doesNotMatch(html, /<script(?![^>]*src=)/, "no inline script");
  assert.doesNotMatch(html, /\sstyle\s*=/, "no inline style attributes");
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, "no inline event handlers");
  for (const f of filesUnder("src").filter((x) => x.endsWith(".js"))) {
    assert.doesNotMatch(read(f), /\.innerHTML\s*=|insertAdjacentHTML|document\.write/, `${f} sets no HTML`);
  }
});

test("the app makes no network requests of its own", () => {
  for (const f of filesUnder("src").filter((x) => x.endsWith(".js"))) {
    const text = read(f);
    assert.doesNotMatch(text, /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|https?:\/\//, `${f} must not call out`);
  }
});

test("the service worker caches the app shell and every shell file exists", () => {
  const sw = read("sw.js");
  const block = /const SHELL = \[([\s\S]*?)\];/.exec(sw)?.[1] ?? "";
  const shell = [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(shell.length > 10);
  for (const p of shell) {
    if (p.startsWith("./")) continue;
    assert.ok(fs.existsSync(path.join(ROOT, p)), `shell file ${p} exists`);
  }
  assert.match(read("src/app.js"), /register\("sw\.js"\)/);
});

// ---- Contrast ----------------------------------------------------------

/** @param {string} block */
function parseVars(block) {
  /** @type {Record<string, string>} */
  const vars = {};
  for (const m of block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) vars[m[1]] = m[2];
  return vars;
}
/** @param {string} hex */
function luminance(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
/** @param {string} a @param {string} b */
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const css = read("src/styles.css");
const light = parseVars(/:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? "");
const dark = parseVars(/:root\[data-theme="dark"\]\s*\{([^}]*)\}/.exec(css)?.[1] ?? "");

const TEXT_PAIRS = [
  ["ink", "bg"], ["ink", "surface"], ["muted", "bg"], ["muted", "surface"], ["accent", "surface"],
  ["accent-ink", "accent"], ["accent-ink", "accent-2"], ["ok", "surface"], ["ok", "ok-bg"], ["warn", "warn-bg"], ["warn", "surface"],
  ["danger", "surface"], ["danger", "danger-bg"], ["ink", "notice-bg"], ["ink", "track"], ["ink", "surface"],
  ["ink", "surface-2"], ["muted", "surface-2"], ["muted", "track"], ["gold-ink", "surface"], ["gold-ink", "bg"], ["gold-ink", "surface-2"],
];
const GRAPHIC_PAIRS = [
  ["focus", "surface"], ["focus", "bg"], ["accent", "surface"], ["band", "track"], ["band", "surface"], ["now", "track"], ["now", "surface"],
  ["ink", "track"], ["gold", "track"], ["gold", "surface"], ["edge", "surface"], ["edge", "bg"],
];

for (const [name, palette] of [["light", light], ["dark", dark]]) {
  test(`${name} theme text meets WCAG AA (4.5:1)`, () => {
    for (const [fg, bg] of TEXT_PAIRS) {
      const ratio = contrast(palette[fg], palette[bg]);
      assert.ok(ratio >= 4.5, `${fg} on ${bg} is ${ratio.toFixed(2)}:1`);
    }
  });
  test(`${name} theme graphics and focus rings meet 3:1`, () => {
    for (const [fg, bg] of GRAPHIC_PAIRS) {
      const ratio = contrast(palette[fg], palette[bg]);
      assert.ok(ratio >= 3, `${fg} on ${bg} is ${ratio.toFixed(2)}:1`);
    }
  });
}

test("both themes define the same colour names", () => {
  assert.deepEqual(Object.keys(light).sort(), Object.keys(dark).sort());
});

// ---- Fonts -------------------------------------------------------------

test("every font file is cached for offline use and listed with its SHA-256 in the notices", async () => {
  const { createHash } = await import("node:crypto");
  const notices = read("THIRD-PARTY-NOTICES.md");
  const sw = read("sw.js");
  const fonts = filesUnder("fonts").filter((f) => f.endsWith(".woff2"));
  assert.ok(fonts.length > 0, "fonts are vendored");
  for (const f of fonts) {
    const sha = createHash("sha256").update(fs.readFileSync(path.join(ROOT, f))).digest("hex");
    assert.ok(notices.includes(`${f}`) && notices.includes(sha), `${f} is listed with SHA-256 ${sha}`);
    assert.ok(sw.includes(`"${f}"`), `${f} is in the service worker's shell`);
    assert.ok(read("src/styles.css").includes(`../${f}`), `${f} is used by the stylesheet`);
  }
  assert.match(notices, /SIL OPEN FONT LICENSE Version 1\.1/);
});

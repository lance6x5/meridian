/* Meridian · © 2026 Silverlight DevTech. All rights reserved. */
// Local static server, Node built-ins only.
//   node scripts/serve.mjs                    http://localhost:5244/ (this computer only)
//   node scripts/serve.mjs --base=/meridian/  also answers under /meridian/, as on GitHub Pages
//   node scripts/serve.mjs --port=5300        another port
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_PORT = 5244;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".md": "text/plain; charset=utf-8",
};

/**
 * @param {{ base?: string }} [opts] base: a sub-path the app is also served under, such as "/meridian/"
 * @returns {http.RequestListener}
 */
export function handler({ base = "" } = {}) {
  const prefix = base ? `/${base.replace(/^\/+|\/+$/g, "")}/` : "";
  return (req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    let rel;
    try {
      rel = decodeURIComponent(url.pathname);
    } catch {
      return send(res, 400, "Bad request");
    }
    if (prefix && rel.startsWith(prefix)) rel = `/${rel.slice(prefix.length)}`;
    const file = path.resolve(ROOT, "." + (rel.endsWith("/") ? `${rel}index.html` : rel));
    const inside = path.relative(ROOT, file);
    // Stay inside the project and never serve dotfiles (.git and friends).
    if (inside.startsWith("..") || path.isAbsolute(inside) || inside.split(path.sep).some((p) => p.startsWith("."))) {
      return send(res, 404, "Not found");
    }
    fs.stat(file, (err, stat) => {
      if (err || !stat.isFile()) return send(res, 404, "Not found");
      res.writeHead(200, {
        "Content-Type": MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream",
        "Content-Length": stat.size,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      });
      fs.createReadStream(file).pipe(res);
    });
  };
}

/** @param {http.ServerResponse} res @param {number} code @param {string} body */
function send(res, code, body) {
  res.writeHead(code, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(body);
}

/**
 * @param {{ port?: number, host?: string, base?: string }} [opts]
 * @returns {Promise<http.Server>}
 */
export function startServer({ port = DEFAULT_PORT, host = "127.0.0.1", base = "" } = {}) {
  const server = http.createServer(handler({ base }));
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve(server));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const portArg = process.argv.find((a) => a.startsWith("--port="));
  const port = portArg ? Number(portArg.split("=")[1]) : process.env.PORT ? Number(process.env.PORT) : DEFAULT_PORT;
  const baseArg = process.argv.find((a) => a.startsWith("--base="));
  const base = baseArg ? baseArg.split("=")[1] : "";
  const url = `http://localhost:${port}/`;
  try {
    await startServer({ port, base });
  } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err).code === "EADDRINUSE") {
      console.error(`Port ${port} is already in use. The app may already be running at ${url}`);
      console.error(`To use another port: node scripts/serve.mjs --port=${port + 1}`);
      if (process.argv.includes("--open")) openBrowser(url);
    } else {
      console.error(err instanceof Error ? err.message : err);
    }
    process.exit(1);
  }
  console.log(`Serving on this computer only: ${url}`);
  if (base) console.log(`Also under ${base}`);
  console.log("Ctrl+C to stop.");
  if (process.argv.includes("--open")) openBrowser(url);
}

/** Open the default browser, now that the server is listening. @param {string} url */
function openBrowser(url) {
  const [cmd, args] =
    process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] :
    process.platform === "darwin" ? ["open", [url]] :
    ["xdg-open", [url]];
  spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {
    console.log(`Open ${url} in your browser.`);
  }).unref();
}

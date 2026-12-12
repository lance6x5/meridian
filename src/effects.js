/* Meridian · © 2026 Silverlight DevTech. All rights reserved. */
// @ts-check
// Celebration and motion: bursts of small stars, a soft chime, and count-ups.
// Everything here stops or shows the final state when the system asks for
// reduced motion.

/** @returns {boolean} */
export function reducedMotion() {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * @typedef {{ x: number, y: number, vx: number, vy: number, life: number, size: number, color: string }} Particle
 */

/** @type {Particle[]} */
let particles = [];
let running = false;

/**
 * Burst of small four-pointed stars from a point on the screen, drawn on a full-page canvas.
 * @param {HTMLCanvasElement} canvas
 * @param {number} x
 * @param {number} y
 * @param {string[]} colors
 */
export function burst(canvas, x, y, colors) {
  if (reducedMotion()) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  for (let i = 0; i < 32; i++) {
    const angle = (Math.PI * 2 * i) / 32 + Math.random() * 0.2;
    const speed = 3 + Math.random() * 5;
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 2,
      life: 1,
      size: 3 + Math.random() * 3,
      color: colors[i % colors.length],
    });
  }
  if (!running) {
    running = true;
    requestAnimationFrame(() => frame(canvas, ctx));
  }
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {CanvasRenderingContext2D} ctx
 */
function frame(canvas, ctx) {
  const dpr = window.devicePixelRatio || 1;
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  particles = particles.filter((p) => p.life > 0);
  for (const p of particles) {
    p.vy += 0.22; // gravity
    p.vx *= 0.98;
    p.x += p.vx;
    p.y += p.vy;
    p.life -= 0.022;
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    star(ctx, p.x, p.y, p.size * 1.6);
  }
  ctx.globalAlpha = 1;
  if (particles.length > 0) requestAnimationFrame(() => frame(canvas, ctx));
  else {
    running = false;
    ctx.clearRect(0, 0, w, h);
  }
}

/**
 * A four-pointed star, like the points of a compass rose or a star on a chart.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x
 * @param {number} y
 * @param {number} r
 */
function star(ctx, x, y, r) {
  const k = r * 0.28;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + k, y - k);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x + k, y + k);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - k, y + k);
  ctx.lineTo(x - r, y);
  ctx.lineTo(x - k, y - k);
  ctx.closePath();
  ctx.fill();
}

/** @type {AudioContext | null} */
let audio = null;

/**
 * A soft two-note chime. Only plays when sound is switched on; the audio
 * context is created on the first call, which is always a user action.
 */
export function chime() {
  const Ctor = /** @type {typeof AudioContext | undefined} */ (window.AudioContext ?? /** @type {any} */ (window).webkitAudioContext);
  if (!Ctor) return;
  audio = audio ?? new Ctor();
  const ctx = audio;
  const t0 = ctx.currentTime;
  [659.25, 987.77].forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t0 + i * 0.12);
    gain.gain.exponentialRampToValueAtTime(0.08, t0 + i * 0.12 + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.12 + 0.6);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t0 + i * 0.12);
    osc.stop(t0 + i * 0.12 + 0.65);
  });
}

/**
 * Count an element's number up (or down) to a new value. The element keeps
 * the value in data-value so the next count starts from where it is now.
 * With reduced motion the final value appears at once.
 * @param {HTMLElement} el
 * @param {number} to
 * @param {(n: number) => string} format
 * @param {number} [ms]
 */
export function countTo(el, to, format, ms = 700) {
  const from = Number(el.dataset.value ?? to);
  el.dataset.value = String(to);
  if (reducedMotion() || from === to) {
    el.textContent = format(to);
    return;
  }
  const t0 = performance.now();
  /** @param {number} now */
  const step = (now) => {
    const k = Math.min(1, (now - t0) / ms);
    const eased = 1 - Math.pow(1 - k, 3);
    el.textContent = format(from + (to - from) * eased);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

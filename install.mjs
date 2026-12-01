#!/usr/bin/env node
// Установщик agent-kit: свои скиллы из skills/, сторонние - из skills.txt через `npx skills add`,
// правила AGENTS.md - в ~/.claude/CLAUDE.md и ~/.codex/AGENTS.md. Без зависимостей.
// Обычно запускается через install.bat / install.sh.
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const KIT = path.dirname(fileURLToPath(import.meta.url));
const WIN = process.platform === "win32";
const HOME = os.homedir();

const HELP = `Установка скиллов и правил для Claude Code и Codex.
Куда и что ставить, установщик спросит сам.

  --plain    без анимации и цвета
  --demo     только показать анимацию и меню: ничего не скачивается и не ставится
  --eye      заставка с глазом вместо черепа
`;

// ---------- параметры
const args = process.argv.slice(2);
const has = (f) => args.includes(f);
if (has("-h") || has("--help")) {
  process.stdout.write(HELP);
  process.exit(0);
}
for (const a of args) {
  if (!["--plain", "--demo", "--eye"].includes(a)) {
    process.stderr.write(`Неизвестный параметр: ${a}\n\n${HELP}`);
    process.exit(1);
  }
}
const DEMO = has("--demo");
const AGENT_NAMES = { "claude-code": "Claude Code", codex: "Codex" };

// ---------- терминал
const out = process.stdout;
const TTY = Boolean(out.isTTY) && !has("--plain") && !process.env.CI;
const COLOR = TTY && !("NO_COLOR" in process.env);
const TRUECOLOR = WIN || Boolean(process.env.WT_SESSION) || /truecolor|24bit/i.test(process.env.COLORTERM || "")
  || /iTerm|WezTerm|vscode|ghostty/i.test(process.env.TERM_PROGRAM || "");
// в старой консоли Windows (conhost + Consolas) нет брайля и галочек. Windows Terminal их рисует, но
// на Windows 11 cmd и PowerShell часто открываются в нём без WT_SESSION - тогда спрашиваем сам
// терминал (probeTerminal). AGENT_KIT_CONHOST=1 - как в старой консоли, на любой системе
let FANCY = !process.env.AGENT_KIT_CONHOST && (!WIN || Boolean(process.env.WT_SESSION));
const glyphs = () => (FANCY ? { spin: "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏", ok: "✔", fail: "✖" } : { spin: "|/-\\", ok: "√", fail: "x" });
let G = glyphs();
// растровый шрифт старой консоли рисует только кодовую страницу 866: остальное - в ASCII
const NARROW = { "«": "<", "»": ">", "•": "*", "…": "...", "♥": "<3", "✔": "v", "✖": "x", "❯": ">" };
const safe = (s) => (FANCY ? s : s.replace(/[«»•…♥✔✖❯]/g, (ch) => NARROW[ch]));

const rgb = ([r, g, b]) => !COLOR ? "" : TRUECOLOR ? `\x1b[38;2;${r};${g};${b}m`
  : `\x1b[38;5;${16 + 36 * Math.round(r / 51) + 6 * Math.round(g / 51) + Math.round(b / 51)}m`;
const bgRgb = ([r, g, b]) => !COLOR ? "" : TRUECOLOR ? `\x1b[48;2;${r};${g};${b}m`
  : `\x1b[48;5;${16 + 36 * Math.round(r / 51) + 6 * Math.round(g / 51) + Math.round(b / 51)}m`;
const RESET = COLOR ? "\x1b[0m" : "";
const BOLD = COLOR ? "\x1b[1m" : "";
const DIM = COLOR ? "\x1b[2m" : "";
const c = (col, s) => rgb(col) + s + RESET;

const NEON = [0, 255, 156];
const MINT = [170, 255, 220];
const DARK = [0, 110, 64];
const WHITE = [235, 255, 245];
const RED = [255, 82, 82];
const STOPS = [[0, 168, 90], [0, 255, 156], [157, 255, 216]];
const clamp = (t) => Math.max(0, Math.min(1, t));
const lerp = (a, b, t) => a + (b - a) * t;
const mix = (a, b, t) => a.map((v, i) => Math.round(lerp(v, b[i], clamp(t))));
function grad(t) {
  const s = clamp(t) * (STOPS.length - 1);
  const i = Math.min(Math.floor(s), STOPS.length - 2);
  return mix(STOPS[i], STOPS[i + 1], s - i);
}

const w = (s) => out.write(safe(s));
const width = () => out.columns || 80;
const visible = (s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").length;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const pick = (s) => s[Math.floor(Math.random() * s.length)];

let cursorHidden = false;
const hideCursor = () => { if (TTY) { w("\x1b[?25l"); cursorHidden = true; } };
const showCursor = () => { if (cursorHidden) { w("\x1b[?25h"); cursorHidden = false; } };
const unraw = () => { try { if (process.stdin.isTTY) process.stdin.setRawMode(false); } catch { /* уже закрыт */ } };
let child = null;
// заставка идёт на отдельном экране терминала (как у TUI); при любом выходе - вернуть обычный
let ALT = false;
const leaveAlt = () => { if (ALT) { out.write("\x1b[?1049l"); ALT = false; } };
process.on("exit", () => { leaveAlt(); unraw(); showCursor(); });
process.on("SIGINT", () => {
  if (child) child.kill();
  showCursor();
  w(`${RESET}\n  Прервано.\n`);
  process.exit(130);
});

// ---------- заставка: череп из точек Брайля рассыпается частицами и собирается в ник;
// в старой консоли Windows (нет брайля) и в узком окне - глаз моргает и рвётся глитчем в ник
const LOGO = [
  "     ██╗██╗   ██╗███████╗████████╗███████╗ █████╗ ██╗   ██╗ ██╗███████╗",
  "     ██║██║   ██║██╔════╝╚══██╔══╝██╔════╝██╔══██╗██║   ██║███║██╔════╝",
  "     ██║██║   ██║███████╗   ██║   ███████╗███████║██║   ██║╚██║█████╗  ",
  "██   ██║██║   ██║╚════██║   ██║   ╚════██║██╔══██║╚██╗ ██╔╝ ██║██╔══╝  ",
  "╚█████╔╝╚██████╔╝███████║   ██║   ███████║██║  ██║ ╚████╔╝  ██║███████╗",
  " ╚════╝  ╚═════╝ ╚══════╝   ╚═╝   ╚══════╝╚═╝  ╚═╝  ╚═══╝   ╚═╝╚══════╝",
];
const LW = LOGO[0].length;
const ROWS = LOGO.length;
const EW = 33; // ширина глаза; по высоте - те же 6 строк, каждая из двух «пикселей»-полублоков
const NOISE = "░▒▓█▀▄■#%&$01<>/\\";

function eyeCells(open, look) {
  const P = ROWS * 2, cx = (EW - 1) / 2, cy = (P - 1) / 2, a = cx + 0.6, h = 5.3;
  const px = Array.from({ length: P }, () => new Array(EW).fill(0));
  const lid = (x, k) => cy + k * h * open * (1 - ((x - cx) / a) ** 2);
  for (const k of [-1, 0.92]) {
    let prev;
    for (let x = 0; x < EW; x++) {
      const y = Math.round(lid(x, k));
      const from = prev === undefined ? y : prev;
      for (let yy = Math.min(from, y); yy <= Math.max(from, y); yy++) if (yy >= 0 && yy < P) px[yy][x] = 1;
      prev = y;
    }
  }
  const ix = cx + look, r = 3.5;
  for (let y = 0; y < P; y++) {
    for (let x = 0; x < EW; x++) {
      if (!(y > lid(x, -1) && y < lid(x, 0.92))) continue;
      const d = Math.hypot(x - ix, y - cy);
      const glint = Math.hypot(x - (ix + 1.2), y - (cy - 1.3)) < 0.9;
      if (d <= r && !glint) px[y][x] = 2;
    }
  }
  const pad = Math.floor((LW - EW) / 2);
  return Array.from({ length: ROWS }, (_, row) => {
    const cells = Array.from({ length: LW }, () => ({ ch: " ", col: DARK }));
    for (let x = 0; x < EW; x++) {
      const t = px[row * 2][x], b = px[row * 2 + 1][x];
      const ch = t && b ? "█" : t ? "▀" : b ? "▄" : " ";
      cells[pad + x] = { ch, col: t === 2 || b === 2 ? MINT : grad(x / EW) };
    }
    return cells;
  });
}

function tear(rows, power) {
  return rows.map((cells) => {
    if (Math.random() > power) return cells;
    const shift = Math.round((Math.random() * 2 - 1) * 7 * power + Math.sign(Math.random() - 0.5));
    const blank = { ch: " ", col: DARK };
    return shift > 0 ? [...new Array(shift).fill(blank), ...cells].slice(0, LW)
      : [...cells.slice(-shift), ...new Array(-shift).fill(blank)];
  });
}

function noisy(rows, amount) {
  return rows.map((cells) => cells.map((cell) => (Math.random() < amount
    ? { ch: pick(NOISE), col: Math.random() < 0.2 ? WHITE : pick([DARK, NEON]) } : cell)));
}

function paint(cells) {
  let s = "", last = null, lastBg = null;
  for (const { ch, col, bg } of cells) {
    // полублок: цвет символа - верхний «пиксель», цвет фона - нижний
    if ((bg || null) !== lastBg) { s += bg ? bgRgb(bg) : COLOR ? "\x1b[49m" : ""; lastBg = bg || null; }
    if (ch !== " " && col !== last) { s += rgb(col); last = col; }
    s += ch;
  }
  return (lastBg ? s : s.replace(/\s+$/, "")) + RESET;
}

// кадры из tools/tui-intro/video2tui.py (.tui.gz): { fps, palette, braille, variants: [{ w, h, frames }] }
function loadFrames(file) {
  try { return JSON.parse(zlib.gunzipSync(fs.readFileSync(file)).toString("utf8")); } catch { return null; }
}

// самый крупный размер кадров, который влезает в окно (с запасом на отступы), иначе null - тогда глаз
function pickVariant(data) {
  if (!data) return null;
  const all = data.variants || [{ w: data.w, h: data.h, frames: data.frames }];
  const rows = out.rows || 24, cols = width();
  const fit = all.filter((v) => v.h + 2 <= rows && v.w + 2 <= cols).sort((a, b) => b.w - a.w)[0];
  if (!fit) return null;
  const v = { ...fit, fps: data.fps, palette: data.palette, braille: data.braille, half: data.half };
  // окно больше самого крупного варианта - растягиваем кадры под окно, сохраняя пропорции
  const H = Math.min(rows - 2, Math.floor((cols - 2) * fit.h / fit.w)), W = Math.round(H * fit.w / fit.h);
  if (W <= fit.w * 1.1) return v;
  return data.half ? scaleHalf(v, W, H) : data.braille ? scaleVariant(v, W, H) : v;
}

// брайль-кадры крупнее: плотность точек исходного кадра (среднее по окну, которое накрывает новая
// точка) и заново расставленные точки упорядоченным растром Байера. Поверхности остаются гладкими,
// без ряби, которая получается, если просто растянуть точки
const DOT_BIT = [[0, 1, 2, 6], [3, 4, 5, 7]];
const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]].map((r) => r.map((v) => (v + 0.5) / 16));
function scaleVariant(v, W, H) {
  const sw = v.w * 2, sh = v.h * 4, tw = W * 2, th = H * 4;
  const make = (i) => {
    const src = [...v.frames[i]];
    const g = new Float32Array(sw * sh);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      const k = ((y >> 2) * v.w + (x >> 1)) * 2;
      g[y * sw + x] = parseInt(src[k + 1], 36) ? ((src[k].codePointAt(0) - 0x2800) >> DOT_BIT[x & 1][y & 3]) & 1 : 0;
    }
    // плотность: среднее по окну источника, которое накрывает точка нового кадра (минимум 3×3)
    const rx = Math.max(1, sw / tw) * 1.5, ry = Math.max(1, sh / th) * 1.5;
    const sample = (fx, fy) => {
      let s = 0, n = 0;
      for (let y = Math.floor(fy - ry); y <= Math.ceil(fy + ry); y++) for (let x = Math.floor(fx - rx); x <= Math.ceil(fx + rx); x++) {
        if (x < 0 || y < 0 || x >= sw || y >= sh) continue;
        const w = Math.max(0, 1 - Math.abs(x - fx) / (rx + 0.5)) * Math.max(0, 1 - Math.abs(y - fy) / (ry + 0.5));
        s += g[y * sw + x] * w; n += w;
      }
      return n ? s / n : 0;
    };
    let buf = "";
    for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
      let n = 0;
      for (let dx = 0; dx < 2; dx++) for (let dy = 0; dy < 4; dy++) {
        const tx = X * 2 + dx, ty = Y * 4 + dy;
        const d = sample((tx + 0.5) * sw / tw - 0.5, (ty + 0.5) * sh / th - 0.5);
        if (d > BAYER[ty & 3][tx & 3]) n |= 1 << DOT_BIT[dx][dy];
      }
      const k = (Math.floor(Y * v.h / H) * v.w + Math.floor(X * v.w / W)) * 2;
      buf += n ? String.fromCodePoint(0x2800 + n) + (src[k + 1] !== "0" ? src[k + 1] : "1") : " 0";
    }
    return buf;
  };
  // кадр считается перед показом (~15 мс при 66 мс на кадр) - без паузы перед заставкой
  return { ...v, w: W, h: H, frames: new Array(v.frames.length), make };
}

// старая консоль Windows (conhost) не рисует брайль: каждую клетку 2×4 точки переводим в блоки
// кодовой страницы 437/866 по плотности: плотные обе половины - ▒▓█, одна - ▀ или ▄, редкие точки - ░
const BLOCKS = new Map();
function toBlock(ch) {
  let b = BLOCKS.get(ch);
  if (b !== undefined) return b;
  const n = ch.codePointAt(0) - 0x2800;
  if (n < 0 || n > 0xff) b = ch;
  else {
    const bit = (k) => (n >> k) & 1;
    const top = bit(0) + bit(3) + bit(1) + bit(4), bottom = bit(2) + bit(5) + bit(6) + bit(7);
    const avg = (top + bottom) / 2;
    b = top >= 2 && bottom >= 2 ? (avg >= 3.5 ? "█" : avg >= 2.5 ? "▓" : "▒")
      : top >= 2 ? "▀" : bottom >= 2 ? "▄" : top + bottom ? "░" : " ";
  }
  BLOCKS.set(ch, b);
  return b;
}

// кадры half: клетка - две цифры палитры (верх, низ), 0 - прозрачно. ▀ рисует верх цветом символа,
// низ - цветом фона; если половина одна - ▀ или ▄ без фона. Полублоки есть и в старой консоли Windows
function halfCells(data, i, AW) {
  const s = data.frames[i], pad = Math.max(0, Math.floor((AW - data.w) / 2)), P = data.palette;
  return Array.from({ length: data.h }, (_, y) => {
    const cells = Array.from({ length: AW }, () => ({ ch: " ", col: DARK }));
    for (let x = 0; x < data.w && pad + x < AW; x++) {
      const k = (y * data.w + x) * 2, t = parseInt(s[k], 36), b = parseInt(s[k + 1], 36);
      cells[pad + x] = t && b ? { ch: "▀", col: P[t], bg: P[b] } : t ? { ch: "▀", col: P[t] }
        : b ? { ch: "▄", col: P[b] } : { ch: " ", col: DARK };
    }
    return cells;
  });
}

// half-кадры крупнее самого большого варианта: каждый «пиксель» - ближайший исходный
function scaleHalf(v, W, H) {
  const make = (i) => {
    const s = v.frames[i];
    let buf = "";
    for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
      const sx = Math.floor(X * v.w / W);
      for (const half of [0, 1]) {
        const py = Math.floor((Y * 2 + half) * v.h * 2 / (H * 2)), k = ((py >> 1) * v.w + sx) * 2 + (py & 1);
        buf += s[k];
      }
    }
    return buf;
  };
  return { ...v, w: W, h: H, frames: new Array(v.frames.length), make };
}

function videoCells(data, i, AW) {
  if (data.make && data.frames[i] === undefined) data.frames[i] = data.make(i);
  if (data.half) return halfCells(data, i, AW);
  const s = [...data.frames[i]], pad = Math.max(0, Math.floor((AW - data.w) / 2));
  const glyph = data.braille && !FANCY ? toBlock : (ch) => ch;
  return Array.from({ length: data.h }, (_, y) => {
    const cells = Array.from({ length: AW }, () => ({ ch: " ", col: DARK }));
    for (let x = 0; x < data.w && pad + x < AW; x++) {
      const k = (y * data.w + x) * 2, ci = parseInt(s[k + 1], 36);
      const ch = ci ? glyph(s[k]) : " ";
      cells[pad + x] = ch !== " " ? { ch, col: data.palette[ci] } : { ch: " ", col: DARK };
    }
    return cells;
  });
}

// частицы последнего кадра слетаются в буквы ника, лишние разлетаются и гаснут
async function morph(frame, last, AW, PL, F) {
  const H = last.length, src = [], TY = Math.max(1, Math.floor((H - LOGO.length) / 2));
  last.forEach((cells, y) => cells.forEach((cell, x) => { if (cell.ch !== " ") src.push({ x, y, ch: cell.ch, col: cell.col }); }));
  for (let i = src.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [src[i], src[j]] = [src[j], src[i]]; }
  const parts = [];
  LOGO.forEach((line, y) => [...line].forEach((ch, x) => {
    if (ch === " ") return;
    const s = src.length ? src[parts.length % src.length] : { x: Math.random() * AW, y: Math.random() * H, col: NEON };
    parts.push({ sx: s.x, sy: s.y, sch: s.ch || pick(NOISE), scol: s.col, x: PL + x, y: TY + y, ch, col: grad(x / LW),
      delay: 0.08 + Math.random() * 0.35 });
  }));
  const cx = AW / 2, cy = H / 2;
  const spares = src.slice(parts.length).map((s) => {
    const a = Math.atan2(s.y - cy, (s.x - cx) / 2) + (Math.random() - 0.5) * 0.6;
    return { ...s, vx: Math.cos(a) * (8 + Math.random() * 18), vy: Math.sin(a) * (4 + Math.random() * 9), life: 0.25 + Math.random() * 0.45 };
  });
  const N = 40;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const grid = Array.from({ length: H }, () => Array.from({ length: AW }, () => ({ ch: " ", col: DARK })));
    const put = (x, y, cell) => { x = Math.round(x); y = Math.round(y); if (y >= 0 && y < H && x >= 0 && x < AW) grid[y][x] = cell; };
    for (const p of spares) {
      if (t >= p.life) continue;
      const k = t / p.life;
      put(p.x + p.vx * k * k, p.y + p.vy * k * k, { ch: k < 0.15 ? p.ch : pick(NOISE), col: mix(p.col, DARK, k) });
    }
    for (const p of parts) {
      const k = clamp((t - p.delay) / (1 - p.delay)), e = ease(k), wob = (1 - e) * 1.5;
      const settled = k >= 0.92;
      put(lerp(p.sx, p.x, e) + (Math.random() - 0.5) * wob, lerp(p.sy, p.y, e), {
        ch: settled || (k > 0.7 && Math.random() < k) ? p.ch : k === 0 ? p.sch : pick(NOISE),
        col: settled ? p.col : k > 0.8 ? WHITE : mix(p.scol, p.col, e),
      });
    }
    frame(t < 0.25 ? tear(grid, 0.3 * (1 - t * 4)) : grid);
    await sleep(F);
  }
}

async function eyeIntro(frame, F) {
  let look = 0;
  for (let i = 0; i <= 12; i++) { frame(eyeCells(ease(i / 12), 0)); await sleep(F); }
  for (const [to, n] of [[-5, 9], [5, 14], [0, 8]]) {
    const from = look;
    for (let i = 1; i <= n; i++) { look = lerp(from, to, ease(i / n)); frame(eyeCells(1, look)); await sleep(F); }
    await sleep(120);
  }
  for (const o of [0.55, 0.15, 0, 0, 0.3, 0.75, 1]) { frame(eyeCells(o, 0)); await sleep(F); }
  await sleep(350);
  for (let i = 0; i < 9; i++) { frame(noisy(tear(eyeCells(1, 0), 0.25 + i * 0.08), 0.02 + i * 0.035)); await sleep(F); }
}

async function intro() {
  if (!TTY || width() < LW + 4) {
    w(`\n  ${BOLD}${c(NEON, "JUSTSAV1E")}${RESET}  ${c(DARK, "agent-kit")}\n`);
    return;
  }
  hideCursor();
  w("\n");
  let lastH = 0;
  const frame = (rows) => {
    if (lastH) w(`\x1b[${lastH}A`);
    lastH = rows.length;
    for (const cells of rows) w(`\r\x1b[2K  ${paint(cells)}\n`);
  };
  const F = 38;
  const video = has("--eye") ? null : pickVariant(loadFrames(path.join(KIT, "frames", "wd2-skull.tui.gz")));
  const AW = video ? Math.max(LW, video.w) : LW, PL = Math.floor((AW - LW) / 2);
  const padded = (rows) => (PL ? rows.map((cells) => [...new Array(PL).fill({ ch: " ", col: DARK }), ...cells]) : rows);
  if (video) {
    // на отдельном экране терминала, по центру окна, как TUI: кадры, срыв на последнем, частицы
    // слетаются в ник. Потом обычный экран - ник и меню остаются в истории терминала, кадры нет.
    // В Windows Terminal точки брайля мелкие - жирное начертание делает их крупнее и плотнее
    const ink = WIN ? BOLD : "";
    w("\x1b[?1049h\x1b[2J");
    ALT = true;
    const top = Math.max(0, Math.floor(((out.rows || 24) - video.h) / 2));
    const left = Math.max(0, Math.floor((width() - AW) / 2));
    const full = (rows) => rows.forEach((cells, y) => w(`\x1b[${top + y + 1};1H\x1b[2K\x1b[${left + 1}G${ink}${paint(cells)}`));
    for (let i = 0; i < video.frames.length; i++) { full(videoCells(video, i, AW)); await sleep(1000 / video.fps); }
    const last = videoCells(video, video.frames.length - 1, AW);
    for (let i = 0; i < 4; i++) { full(noisy(tear(last, 0.4 + i * 0.1), 0.02 + i * 0.03)); await sleep(F); }
    await morph(full, last, AW, PL, F);
    await sleep(250);
    leaveAlt();
  } else {
    await eyeIntro(frame, F);
  }

  const th = LOGO.map((line) => [...line].map((_, x) => (x / LW) * 0.55 + Math.random() * 0.45));
  const N = video ? -1 : 24; // после черепа ник уже собран частицами
  for (let i = 0; i <= N; i++) {
    const p = i / N;
    let rows = LOGO.map((line, y) => [...line].map((ch, x) => {
      if (p >= th[y][x]) return { ch, col: grad(x / LW) };
      if (ch === " " && Math.random() > 0.14) return { ch: " ", col: DARK };
      return { ch: pick(NOISE), col: Math.random() < 0.12 ? WHITE : DARK };
    }));
    if (p < 0.6) rows = tear(rows, 0.35 * (1 - p));
    frame(rows);
    await sleep(F);
  }
  for (let s = -10; s <= LW + 14; s += 3) {
    frame(padded(LOGO.map((line, y) => [...line].map((ch, x) => ({
      ch, col: mix(grad(x / LW), WHITE, 1 - Math.abs(x - y * 2 - s) / 5),
    })))));
    await sleep(16);
  }
  frame(padded(LOGO.map((line) => [...line].map((ch, x) => ({ ch, col: grad(x / LW) })))));

  w("\n  ");
  for (const ch of "agent-kit » скиллы и правила для Claude Code и Codex") { w(c(MINT, ch)); await sleep(9); }
  w(`\n  ${c(DARK, "github.com/Justsav1e/agent-kit")}\n`);
}

// ---------- вывод шагов
const plural = (n, [one, few, many]) => {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
};
const skillsWord = (n) => plural(n, ["скилл", "скилла", "скиллов"]);
const tilde = (p) => (p.startsWith(HOME) ? "~" + p.slice(HOME.length) : p);
const section = (title) => w(`\n  ${c(NEON, "»")} ${BOLD}${title}${RESET}\n`);
const okLine = (text, note = "") => w(`  ${c(NEON, G.ok)} ${text}${note ? `  ${c(DARK, note)}` : ""}\n`);
const failLine = (text, note = "") => w(`  ${c(RED, G.fail)} ${text}${note ? `  ${c(RED, note)}` : ""}\n`);

let live = 0;
function drawLive(lines) {
  if (live) w(`\x1b[${live}A\x1b[0J`);
  for (const l of lines) w(`\r${l}\n`);
  live = lines.length;
}
function clearLive() {
  if (live) { w(`\x1b[${live}A\x1b[0J`); live = 0; }
}

function bar(done, total, tick) {
  const size = Math.max(10, Math.min(32, width() - 34));
  const f = total ? done / total : 1, n = Math.round(f * size);
  const glow = tick % (n + 8);
  let s = "";
  for (let i = 0; i < size; i++) {
    s += i < n ? c(mix(grad(i / size), WHITE, 1 - Math.abs(i - glow) / 2.5), "█") : c(DARK, "░");
  }
  return `  ${s}  ${BOLD}${String(Math.round(f * 100)).padStart(3)}%${RESET}  ${c(DARK, `${done}/${total}`)}`;
}

function fail(msg) {
  showCursor();
  w(`\n  ${c(RED, G.fail)} ${msg}\n\n`);
  process.exit(1);
}

// команда целиком, без вывода на экран; на Windows claude/codex/npx - это .cmd, поэтому через shell одной строкой
function run(cmd, args) {
  const r = WIN ? spawnSync([cmd, ...args].join(" "), { shell: true, encoding: "utf8" })
    : spawnSync(cmd, args, { encoding: "utf8" });
  return r.status === 0;
}

// Context7 - MCP со свежей документацией библиотек, на него опирается скилл context7-docs. Ключ не нужен
const CONTEXT7 = ["context7", "--", "npx", "-y", "@upstash/context7-mcp"];
const CLI = { "claude-code": ["claude", ["--scope", "user"]], codex: ["codex", []] };
function connectContext7(agents) {
  for (const agent of agents) {
    const [cli, scope] = CLI[agent];
    if (DEMO) { okLine(AGENT_NAMES[agent], "демо - не подключено"); continue; }
    if (run(cli, ["mcp", "get", "context7"])) { okLine(AGENT_NAMES[agent], "уже подключён"); continue; }
    if (run(cli, ["mcp", "add", ...scope, ...CONTEXT7])) okLine(AGENT_NAMES[agent]);
    else failLine(AGENT_NAMES[agent], `не вышло, вручную: ${cli} mcp add ${[...scope, ...CONTEXT7].join(" ")}`);
  }
}

function version(cmd) {
  const r = WIN ? spawnSync(`${cmd} --version`, { shell: true, encoding: "utf8" })
    : spawnSync(cmd, ["--version"], { encoding: "utf8" });
  return r.status === 0 ? (r.stdout || "").trim().replace(/^git version /, "") : null;
}

// ---------- установка
const quote = (a) => (/[\s&()^|<>"]/.test(a) ? `"${a}"` : a);

function install(task, agents, log) {
  if (DEMO) return sleep(350 + Math.random() * 900).then(() => true);
  const a = ["-y", "skills", "add", task.src, "-g", ...agents.flatMap((x) => ["-a", x]), "-s", ...task.names, "-y",
    ...(task.copy ? ["--copy"] : [])];
  log.write(`\n$ npx ${a.join(" ")}\n`);
  return new Promise((resolve) => {
    // на Windows npx - это npx.cmd, его запускаем через shell одной строкой (массив + shell Node 24 не любит)
    const opts = { cwd: KIT, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, DISABLE_TELEMETRY: "1" } };
    child = WIN ? spawn(`npx ${a.map(quote).join(" ")}`, { ...opts, shell: true }) : spawn("npx", a, opts);
    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });
    child.on("error", (e) => { log.write(`${e}\n`); child = null; resolve(false); });
    child.on("close", (code) => { child = null; resolve(code === 0); });
  });
}

function readTasks() {
  const own = fs.readdirSync(path.join(KIT, "skills"))
    .filter((d) => fs.existsSync(path.join(KIT, "skills", d, "SKILL.md"))).length;
  const tasks = [{ label: "свои скиллы (skills/)", src: "./skills", names: ["*"], count: own, copy: true }];
  for (const raw of fs.readFileSync(path.join(KIT, "skills.txt"), "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [repo, ...names] = line.split(/\s+/);
    if (names.length) tasks.push({ label: repo, src: repo, names, count: names.length });
  }
  return tasks;
}

function openLog() {
  if (DEMO) return { file: null, stream: fs.createWriteStream(os.devNull) };
  for (const dir of [KIT, os.tmpdir()]) {
    try {
      fs.accessSync(dir, fs.constants.W_OK);
      const file = path.join(dir, dir === KIT ? "install.log" : "agent-kit-install.log");
      return { file, stream: fs.createWriteStream(file) };
    } catch { /* следующая папка */ }
  }
  return { file: null, stream: fs.createWriteStream(os.devNull) };
}

function placeRules(agents) {
  const targets = { "claude-code": [".claude", "CLAUDE.md"], codex: [".codex", "AGENTS.md"] };
  for (const agent of agents) {
    if (!targets[agent]) continue;
    if (DEMO) { okLine(`~/${targets[agent].join("/")}`, "демо - не записано"); continue; }
    const dir = path.join(HOME, targets[agent][0]), file = path.join(dir, targets[agent][1]);
    fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(file)) {
      const side = file.replace(/\.md$/, ".agent-kit.md");
      fs.copyFileSync(path.join(KIT, "AGENTS.md"), side);
      w(`  ${c(MINT, "•")} ${tilde(file)} уже есть, не трогаю ${c(DARK, `- правила рядом: ${path.basename(side)}`)}\n`);
    } else {
      fs.copyFileSync(path.join(KIT, "AGENTS.md"), file);
      okLine(tilde(file));
    }
  }
}

// рабочая папка (workspace/) и ревьюеры (agents/) - копии шаблона с журналом .agent-kit.json
// (файл → хеш того, что мы положили). Повторный запуск: нетронутое пользователем - обновляем,
// изменённое или удалённое им - не трогаем, своё (не наше) - не трогаем никогда.
// Символические ссылки не открываем: пишем только обычные файлы внутри цели.
const KIT_PATH = (s) => s.replaceAll("~/.agent-kit", tilde(KIT));
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

function syncTemplate(src, dst, { rewrite = (s) => s } = {}) {
  const stat = { added: 0, updated: 0, kept: 0, skipped: 0 };
  const root = path.resolve(dst);
  const journalFile = path.join(root, ".agent-kit.json");
  const isLink = (p) => { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } };
  if (isLink(root)) { stat.skipped++; return stat; }
  fs.mkdirSync(root, { recursive: true });
  let journal = {};
  try { if (!isLink(journalFile)) journal = JSON.parse(fs.readFileSync(journalFile, "utf8")); } catch { journal = {}; }
  const walk = (from, rel) => {
    for (const e of fs.readdirSync(from, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      const to = path.join(root, ...r.split("/"));
      if (isLink(to) || path.relative(root, to).startsWith("..")) { stat.skipped++; continue; }
      if (e.isDirectory()) { fs.mkdirSync(to, { recursive: true }); walk(path.join(from, e.name), r); continue; }
      const body = Buffer.from(rewrite(fs.readFileSync(path.join(from, e.name), "utf8")), "utf8");
      const ours = journal[r];
      if (!fs.existsSync(to)) {
        if (ours) { stat.kept++; continue; }        // удалил пользователь - не возвращаем
        fs.writeFileSync(to, body, { flag: "wx" });  // wx: не писать поверх того, что появилось между проверкой и записью
        journal[r] = sha(body); stat.added++;
      } else if (ours && sha(fs.readFileSync(to)) === ours) {
        if (ours !== sha(body)) { fs.writeFileSync(to, body); journal[r] = sha(body); stat.updated++; }
        else stat.kept++;
      } else stat.kept++;                             // изменён пользователем или не наш
    }
  };
  walk(src, "");
  if (!isLink(journalFile)) fs.writeFileSync(journalFile, JSON.stringify(journal, null, 1) + "\n");
  return stat;
}

function placeWorkspace(dir) {
  if (DEMO) { okLine(tilde(dir), "демо - не создано"); return; }
  const fresh = !fs.existsSync(dir);
  const st = syncTemplate(path.join(KIT, "workspace"), dir, { rewrite: KIT_PATH });
  const files = (n) => `${n} ${plural(n, ["файл", "файла", "файлов"])}`;
  okLine(tilde(dir), fresh ? `создана, ${files(st.added)}`
    : `новых ${st.added}, обновлено ${st.updated}, не тронуто ${st.kept}${st.skipped ? `, ссылок пропущено ${st.skipped}` : ""}`);
}

// независимые ревьюеры для Claude Code: code-reviewer и security-reviewer (~/.claude/agents)
function placeReviewers(agents) {
  if (!agents.includes("claude-code")) return;
  if (DEMO) { okLine("code-reviewer, security-reviewer", "демо - не записано"); return; }
  const st = syncTemplate(path.join(KIT, "agents"), path.join(HOME, ".claude", "agents"), { rewrite: KIT_PATH });
  okLine("code-reviewer, security-reviewer", st.added || st.updated ? "на месте" : "без изменений");
}

function box(lines) {
  const inner = Math.max(...lines.map(visible)) + 4;
  const edge = (l, r) => [...(l + "═".repeat(inner) + r)].map((ch, i) => c(grad(i / (inner + 2)), ch)).join("");
  w(`\n  ${edge("╔", "╗")}\n`);
  for (const l of lines) {
    w(`  ${c(grad(0), "║")}  ${l}${" ".repeat(inner - 4 - visible(l))}  ${c(grad(1), "║")}\n`);
  }
  w(`  ${edge("╚", "╝")}\n`);
}

// ответы в режиме --plain: строки копим в очереди, чтобы не терять ввод, набранный заранее
let lines = null;
const waiters = [];
function readLine() {
  if (!lines) {
    lines = [];
    readline.createInterface({ input: process.stdin, terminal: false })
      .on("line", (l) => (waiters.length ? waiters.shift()(l) : lines.push(l)));
  }
  return lines.length ? Promise.resolve(lines.shift()) : new Promise((r) => waiters.push(r));
}

// ---------- выбор: стрелки или цифра, Enter. Без терминала на входе (CI, перенаправление) - первый пункт по умолчанию
async function choose(title, items, def = 0) {
  section(title);
  const line = (it) => `${it.label}${it.note ? `  ${c(DARK, it.note)}` : ""}`;
  if (!process.stdin.isTTY) { okLine(line(items[def])); return def; }
  if (!TTY) {
    items.forEach((it, i) => w(`    ${i + 1}. ${line(it)}\n`));
    w(`  Номер [${def + 1}]: `);
    const n = parseInt(await readLine(), 10);
    const sel = n >= 1 && n <= items.length ? n - 1 : def;
    okLine(line(items[sel]));
    return sel;
  }
  let cur = def;
  const draw = () => drawLive([
    ...items.map((it, i) => (i === cur ? `  ${c(NEON, "❯")} ${BOLD}${it.label}${RESET}` : `    ${c(DARK, it.label)}`)
      + (it.note ? `  ${c(DARK, it.note)}` : "")),
    c(DARK, "  стрелки или цифра - выбрать, Enter - дальше"),
  ]);
  hideCursor();
  draw();
  const stdin = process.stdin;
  stdin.setRawMode(true);
  stdin.setEncoding("utf8");
  stdin.resume();
  const sel = await new Promise((resolve) => {
    const onKey = (k) => {
      if (k === "\x03") { unraw(); process.emit("SIGINT"); return; }
      if (k === "\x1b[A" || k === "k") cur = (cur + items.length - 1) % items.length;
      else if (k === "\x1b[B" || k === "j") cur = (cur + 1) % items.length;
      else if (/^[1-9]$/.test(k) && +k <= items.length) cur = +k - 1;
      else if (k === "\r" || k === "\n") { stdin.off("data", onKey); resolve(cur); return; }
      else return;
      draw();
    };
    stdin.on("data", onKey);
  });
  unraw();
  stdin.pause();
  clearLive();
  okLine(line(items[sel]));
  return sel;
}

// Windows без WT_SESSION: Primary Device Attributes (ESC [ c). Windows Terminal отвечает как VT500+
// (ESC [ ? 6x ; …), старая консоль - ESC [ ? 1 ; 0 c или молчит. Нет ответа за 300 мс - старая консоль
async function probeTerminal() {
  if (!WIN || FANCY || process.env.AGENT_KIT_CONHOST || !TTY || !process.stdin.isTTY) return;
  const stdin = process.stdin;
  let got = "";
  try {
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    stdin.resume();
    const done = new Promise((resolve) => {
      const onData = (d) => { got += d; if (/\x1b\[\?[\d;]*c/.test(got)) finish(); };
      const timer = setTimeout(() => finish(), 300);
      function finish() { clearTimeout(timer); stdin.off("data", onData); resolve(); }
      stdin.on("data", onData);
    });
    out.write("\x1b[c");
    await done;
  } catch { /* без ответа - остаёмся на старой консоли */ }
  try { stdin.setRawMode(false); } catch { /* уже не терминал */ }
  stdin.pause();
  const m = /\x1b\[\?(\d+)/.exec(got);
  if (m && Number(m[1]) >= 60) { FANCY = true; G = glyphs(); }
}

async function main() {
  await probeTerminal();
  await intro();

  if (DEMO) w(`\n  ${c(MINT, "Демо: ничего не скачивается и не устанавливается")}\n`);
  section("Проверка");
  // всё сразу, одним списком: иначе человек ставит одно, запускает снова - и узнаёт про второе
  const [major] = process.versions.node.split(".").map(Number);
  const git = version("git"), npx = version("npx");
  const missing = [];
  if (major < 22) missing.push([`Node.js ${process.versions.node} - нужен 22 или новее`, "https://nodejs.org", "OpenJS.NodeJS.LTS"]);
  else okLine(`Node.js ${process.versions.node}`);
  if (!npx) missing.push(["npm и npx (ставятся вместе с Node.js)", "https://nodejs.org", "OpenJS.NodeJS.LTS"]);
  else okLine(`npx ${npx}`);
  if (!git) missing.push(["git", "https://git-scm.com", "Git.Git"]);
  else okLine(`git ${git}`);
  if (missing.length) {
    for (const [what, url] of missing) failLine(what, url);
    if (WIN) {
      w(`\n  ${c(MINT, "Через winget:")}\n`);
      for (const id of new Set(missing.map((m) => m[2]))) w(`    winget install -e --id ${id}\n`);
    }
    fail("Поставьте всё из списка выше, откройте новое окно терминала и запустите установщик ещё раз");
  }

  const found = { "claude-code": Boolean(version("claude")), codex: Boolean(version("codex")) };
  const mark = (a) => (found[a] ? "найден" : "не найден");
  const where = [
    { label: "Claude Code и Codex", agents: ["claude-code", "codex"] },
    { label: "Только Claude Code", note: mark("claude-code"), agents: ["claude-code"] },
    { label: "Только Codex", note: mark("codex"), agents: ["codex"] },
  ];
  const agents = where[await choose("Куда ставить", where,
    found["claude-code"] && !found.codex ? 1 : found.codex && !found["claude-code"] ? 2 : 0)].agents;
  const all = readTasks();
  const own = all[0].count, others = all.slice(1).reduce((n, t) => n + t.count, 0);
  const ownOnly = (await choose("Что ставить", [
    { label: "Всё", note: `мои ${own} + ${others} сторонних` },
    { label: "Только мои скиллы", note: `${own} ${skillsWord(own)} из skills/` },
  ])) === 1;

  const tasks = ownOnly ? all.slice(0, 1) : all;
  const withCli = agents.filter((a) => found[a]);
  const context7 = withCli.length > 0 && (await choose("Context7 - свежая документация библиотек для агента", [
    { label: "Подключить", note: "бесплатно, без ключа" },
    { label: "Не нужно" },
  ])) === 0;
  const homeWs = path.join(HOME, "agent-workspace");
  const here = process.cwd();
  const inside = (a, b) => { const r = path.relative(b, a); return r === "" || (!r.startsWith("..") && !path.isAbsolute(r)); };
  // текущую папку предлагаем, только если это не дом, не сам набор и не чужой git-проект
  const hereOk = here !== HOME && !inside(here, KIT) && path.resolve(here) !== homeWs
    && !spawnSync("git", ["-C", here, "rev-parse", "--is-inside-work-tree"], { encoding: "utf8" }).stdout?.startsWith("true");
  const wsItems = [
    { label: "Создать рабочую папку", note: tilde(homeWs), dir: homeWs },
    ...(hereOk ? [{ label: "В текущей папке", note: tilde(here), dir: here }] : []),
    { label: "Не нужно", note: "только скиллы и правила", dir: null },
  ];
  // без терминала (CI, перенаправление) молча папку не создаём
  const workspace = wsItems[await choose("Рабочая папка - правила, процессы и шаблон проекта", wsItems,
    process.stdin.isTTY ? 0 : wsItems.length - 1)].dir;
  const total = tasks.reduce((s, t) => s + t.count, 0);
  const log = openLog();
  section(`Скиллы: ${total} ${skillsWord(total)} из ${tasks.length} ${plural(tasks.length, ["источника", "источников", "источников"])}`);

  const labelW = Math.min(Math.max(...tasks.map((t) => t.label.length)), Math.max(12, width() - 36));
  const label = (t) => (t.label.length > labelW ? t.label.slice(0, labelW - 1) + "…" : t.label.padEnd(labelW));
  const failed = [];
  let done = 0, tick = 0;
  hideCursor();
  for (const task of tasks) {
    const start = Date.now();
    const secs = () => `${((Date.now() - start) / 1000).toFixed(1)}s`;
    let timer = null;
    if (TTY) {
      const render = () => drawLive([
        `  ${c(NEON, G.spin[tick % G.spin.length])} ${label(task)}  ${c(DARK, `${task.count} ${skillsWord(task.count)}  ${secs()}`)}`,
        bar(done, total, tick++),
      ]);
      render();
      timer = setInterval(render, 80);
    } else {
      w(`  … ${task.label}\n`);
    }
    const ok = await install(task, agents, log.stream);
    clearInterval(timer);
    clearLive();
    if (ok) {
      done += task.count;
      okLine(label(task), `${String(task.count).padStart(2)}  ${secs()}`);
    } else {
      failed.push(task.label);
      failLine(label(task), "не поставился");
    }
  }
  if (TTY) {
    drawLive([bar(done, total, -100)]);
    live = 0;
  }
  await new Promise((r) => log.stream.end(r));

  section("Правила для агента");
  placeRules(agents);
  placeReviewers(agents);
  if (workspace) {
    section("Рабочая папка");
    placeWorkspace(workspace);
  }
  if (context7) {
    section("Context7");
    connectContext7(withCli);
  }

  const who = agents.map((a) => AGENT_NAMES[a]).join(" и ");
  const lines = failed.length
    ? [`${BOLD}${c(RED, "Почти готово")}${RESET}: ${done} из ${total} ${skillsWord(total)}`,
      `Не поставились: ${failed.join(", ")}`,
      `Подробности: ${log.file ? tilde(log.file) : "лог недоступен"}`,
      "Запустите ещё раз - установленное просто обновится"]
    : [`${BOLD}${c(NEON, "Готово")}${RESET}: ${done} ${skillsWord(done)} на месте`,
      `Перезапустите ${who} - скиллы появятся`,
      ...(workspace ? [`Работайте из ${tilde(workspace)}: агент начнёт с START-HERE.md`] : []),
      c(DARK, "Повторный запуск обновит всё до свежих версий")];
  box(lines);
  w(`\n  ${c(DARK, "justsav1e")} ${c(NEON, "♥")}\n\n`);
  showCursor();
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => fail(e && e.message ? e.message : String(e)));

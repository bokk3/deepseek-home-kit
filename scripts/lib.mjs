// Shared helpers for the setup, start and autostart scripts. Node 20+, no dependencies.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const IS_WIN = process.platform === "win32";
export const IS_MAC = process.platform === "darwin";
// KIT_HOME lets you dry-run setup against a throwaway folder instead of your real home.
export const HOME = process.env.KIT_HOME || os.homedir();
export const LOG_DIR = path.join(ROOT, "logs");

export const DEFAULTS = { CHAT_PORT: "8787", PASEO_PORT: "6767", HARNESS_PORT: "3080" };

// Choices made by setup (Tailscale name, whether the harness is enabled), read by start.mjs.
export const STATE_FILE = path.join(ROOT, ".kit-state.json");
export const readState = () => readJson(STATE_FILE, {});
export const writeState = (s) => writeJson(STATE_FILE, s);

/** Parse ROOT/.env (KEY=VALUE lines, optional quotes, # comments). Real env vars win. */
export function readEnv() {
  const out = { ...DEFAULTS };
  try {
    for (const line of fs.readFileSync(path.join(ROOT, ".env"), "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"]*?)"?\s*$/);
      if (m) out[m[1]] = m[2];
    }
  } catch {}
  for (const k of Object.keys(out)) if (process.env[k]) out[k] = process.env[k];
  if (process.env.DEEPSEEK_API_KEY) out.DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY;
  return out;
}

export function hasRealKey(env) {
  const k = env.DEEPSEEK_API_KEY || "";
  return k.startsWith("sk-") && !k.includes("your");
}

// On Windows, npm-installed commands are .cmd shims that need a shell. Node warns when
// args are passed alongside shell:true, so build one quoted command line instead.
export function spawnArgs(cmd, args, opts) {
  const useShell = opts.shell ?? IS_WIN;
  if (!useShell) return [cmd, args, { ...opts, shell: false }];
  const quote = (a) => (/[\s"&|<>^]/.test(a) ? `"${String(a).replace(/"/g, '\\"')}"` : a);
  return [[cmd, ...args].map(quote).join(" "), [], { ...opts, shell: true }];
}

/** Run a command, inheriting output. */
export function run(cmd, args = [], opts = {}) {
  const [c, a, o] = spawnArgs(cmd, args, { stdio: "inherit", ...opts });
  return spawnSync(c, a, o).status === 0;
}

/** Run a command and return trimmed stdout, or null on failure. */
export function capture(cmd, args = [], opts = {}) {
  const [c, a, o] = spawnArgs(cmd, args, { encoding: "utf8", ...opts });
  const r = spawnSync(c, a, o);
  return r.status === 0 ? (r.stdout || "").trim() : null;
}

/** First match for a command on PATH, or null. */
export function which(name) {
  const out = capture(IS_WIN ? "where" : "which", [name]);
  return out ? out.split(/\r?\n/)[0].trim() : null;
}

export function isListening(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const s = net.connect({ port: Number(port), host });
    s.once("connect", () => { s.destroy(); resolve(true); });
    s.once("error", () => resolve(false));
    s.setTimeout(1500, () => { s.destroy(); resolve(false); });
  });
}

export function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

export function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
}

export const say = (msg) => console.log(msg);
export const ok = (msg) => console.log("  ✔ " + msg);
export const warn = (msg) => console.log("  ! " + msg);
export function fail(msg) {
  console.error("\n  ✘ " + msg + "\n");
  process.exit(1);
}

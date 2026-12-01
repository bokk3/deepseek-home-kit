#!/usr/bin/env node
// Starts the web chat server and the Paseo daemon if they aren't already running.
// Safe to run any time; used by setup and by the autostart entry.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { ROOT, LOG_DIR, readEnv, readState, readJson, isListening, run, capture, which, ok, warn } from "./lib.mjs";

/** Path to DeepSeek Harness's CLI script in npm's global folder, or null if not installed. */
function harnessEntry() {
  const root = capture("npm", ["root", "-g"]);
  if (!root) return null;
  const pkgDir = path.join(root, "@deepseek-ai", "dsh");
  const bin = readJson(path.join(pkgDir, "package.json"), {}).bin;
  const rel = typeof bin === "string" ? bin : bin && bin.dsh;
  const entry = rel && path.join(pkgDir, rel);
  return entry && fs.existsSync(entry) ? entry : null;
}

const env = readEnv();
const state = readState();
fs.mkdirSync(LOG_DIR, { recursive: true });
const stamp = () => new Date().toISOString();
const log = (msg) => fs.appendFileSync(path.join(LOG_DIR, "start.log"), `${stamp()}  ${msg}\n`);

// Web chat
if (await isListening(env.CHAT_PORT)) {
  ok(`Web chat already running on port ${env.CHAT_PORT}`);
  log("chat: already running");
} else {
  const out = fs.openSync(path.join(LOG_DIR, "chat.log"), "a");
  const child = spawn(process.execPath, [path.join(ROOT, "chat", "server.js")], {
    cwd: ROOT,
    detached: true,
    stdio: ["ignore", out, out],
    windowsHide: true,
  });
  child.unref();
  ok(`Started web chat on port ${env.CHAT_PORT}`);
  log(`chat: started pid ${child.pid}`);
}

// Paseo daemon
if (await isListening(env.PASEO_PORT)) {
  ok(`Paseo already running on port ${env.PASEO_PORT}`);
  log("paseo: already running");
} else if (!which("paseo")) {
  warn("Paseo isn't installed (run node scripts/setup.mjs)");
  log("paseo: not installed");
} else {
  const started = run("paseo", ["daemon", "start"], { stdio: "ignore" });
  if (started) ok("Started Paseo");
  else warn("Paseo failed to start. Check ~/.paseo/daemon.log");
  log(`paseo: start ${started ? "ok" : "failed"}`);
}

// DeepSeek Harness (only if setup was run with --harness)
if (state.harness) {
  if (await isListening(env.HARNESS_PORT)) {
    ok(`DeepSeek Harness already running on port ${env.HARNESS_PORT}`);
    log("harness: already running");
  } else if (!harnessEntry()) {
    warn("DeepSeek Harness isn't installed (run node scripts/setup.mjs --harness)");
    log("harness: not installed");
  } else {
    const harnessArgs = ["web", "--no-open", "--port", String(env.HARNESS_PORT)];
    if (state.tsName) {
      harnessArgs.push("--public-url", `https://${state.tsName}:10000/`, "--trusted-host", state.tsName);
    }
    // Truncate the log each start so harness-link.mjs only sees the current sign-in link.
    const out = fs.openSync(path.join(LOG_DIR, "harness.log"), "w");
    // Run its entry script with node directly: a detached launch through the Windows .cmd shim dies.
    const child = spawn(process.execPath, [harnessEntry(), ...harnessArgs], {
      cwd: ROOT,
      detached: true,
      stdio: ["ignore", out, out],
      windowsHide: true,
      env: { ...process.env, DEEPSEEK_API_KEY: env.DEEPSEEK_API_KEY || "", DSH_TELEMETRY_MODE: "DISABLED" },
    });
    child.unref();
    ok(`Started DeepSeek Harness on port ${env.HARNESS_PORT} (sign-in link: node scripts/harness-link.mjs)`);
    log(`harness: started pid ${child.pid}`);
  }
}

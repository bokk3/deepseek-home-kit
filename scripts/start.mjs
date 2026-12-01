#!/usr/bin/env node
// Starts the web chat server and the Paseo daemon if they aren't already running.
// Safe to run any time; used by setup and by the autostart entry.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { ROOT, LOG_DIR, readEnv, isListening, run, which, ok, warn } from "./lib.mjs";

const env = readEnv();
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

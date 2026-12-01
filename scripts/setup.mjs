#!/usr/bin/env node
// One-time setup: checks prerequisites, installs Paseo, adds a "DeepSeek" provider to Paseo,
// then starts the chat server and the Paseo daemon.
//
//   node scripts/setup.mjs                 set up and start everything (local access only)
//   node scripts/setup.mjs --tailscale     also share both on your tailnet over HTTPS
//   node scripts/setup.mjs --no-install    skip installing/updating the Paseo CLI
//   node scripts/setup.mjs --no-start      write the config only; start nothing
//   node scripts/setup.mjs --harness       also install DeepSeek's own agent web UI (DeepSeek Harness)
//   node scripts/setup.mjs --no-harness    stop starting the harness (doesn't uninstall it)
//
// Flags combine, e.g.  node scripts/setup.mjs --tailscale --harness
//
// Safe to run again: it merges into existing Paseo config instead of replacing it.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT, HOME, IS_WIN, readEnv, hasRealKey, run, capture, which, readJson, writeJson, readState, writeState, say, ok, warn, fail } from "./lib.mjs";

const args = new Set(process.argv.slice(2));
const env = readEnv();
const state = readState();
const wantHarness = !args.has("--no-harness") && (args.has("--harness") || state.harness === true);

say("\nDeepSeek home kit setup\n");

// 1. Node version (the harness needs a newer Node than the rest)
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 20) fail(`Node ${process.versions.node} is too old. Install Node 20 or newer from https://nodejs.org`);
if (wantHarness && (major < 24 || (major === 24 && minor < 9)))
  fail(`DeepSeek Harness needs Node 24.9 or newer (you have ${process.versions.node}). Update Node from https://nodejs.org, or run setup without --harness.`);
ok(`Node ${process.versions.node}`);

// 2. API key
if (!fs.existsSync(path.join(ROOT, ".env"))) {
  fs.copyFileSync(path.join(ROOT, ".env.example"), path.join(ROOT, ".env"));
  fail(`Created .env from .env.example. Open ${path.join(ROOT, ".env")}, paste your DeepSeek API key, then run setup again.`);
}
if (!hasRealKey(env)) fail(`No DeepSeek API key in ${path.join(ROOT, ".env")}. Set DEEPSEEK_API_KEY=sk-... and run setup again.`);

try {
  const r = await fetch("https://api.deepseek.com/user/balance", { headers: { Authorization: "Bearer " + env.DEEPSEEK_API_KEY } });
  if (r.status === 401) fail("DeepSeek rejected the API key. Check DEEPSEEK_API_KEY in .env.");
  if (r.ok) {
    const j = await r.json();
    const b = (j.balance_infos || [])[0];
    ok(`API key works${b ? ` (balance ${b.total_balance} ${b.currency})` : ""}`);
    if (!j.is_available) warn("The account has no credit. Top up at platform.deepseek.com before using it.");
  } else warn(`Couldn't check the key (DeepSeek answered ${r.status}). Continuing.`);
} catch {
  warn("Couldn't reach DeepSeek to check the key. Continuing.");
}

// 3. Claude Code (Paseo uses it as the agent; DeepSeek supplies the model)
const claudeCandidates = [
  process.env.CLAUDE_PATH,
  which(IS_WIN ? "claude.exe" : "claude"),
  path.join(HOME, ".local", "bin", IS_WIN ? "claude.exe" : "claude"),
  path.join(os.homedir(), ".local", "bin", IS_WIN ? "claude.exe" : "claude"),
].filter(Boolean);
let claude = claudeCandidates.find((p) => fs.existsSync(p) && !/\.(cmd|ps1)$/i.test(p));
if (!claude) {
  fail(
    "Claude Code isn't installed. Install it with the official installer, then run setup again:\n" +
      (IS_WIN
        ? "      irm https://claude.ai/install.ps1 | iex        (in PowerShell)"
        : "      curl -fsSL https://claude.ai/install.sh | bash") +
      "\n    You do not need a Claude account or subscription: DeepSeek answers every request."
  );
}
claude = claude.replace(/\\/g, "/");
ok(`Claude Code found at ${claude}`);

// 4. Paseo CLI
if (!args.has("--no-install")) {
  say("  … installing the Paseo CLI (takes a few minutes the first time)");
  const installed = run("npm", ["install", "-g", "@getpaseo/cli", "--allow-scripts=esbuild,node-pty,msgpackr-extract"]);
  if (!installed)
    fail(
      "Installing Paseo failed. See the npm output above." +
        (!IS_WIN ? "\n    If it says EACCES (permission denied), point npm at your home folder: see \"Linux\" in the README." : "")
    );
}
if (!which("paseo")) fail("The paseo command isn't on PATH. Open a new terminal (so PATH refreshes) and run setup again with --no-install.");
ok(`Paseo ${capture("paseo", ["--version"]) || ""}`.trim());

// 4b. DeepSeek Harness (optional)
if (wantHarness) {
  if (!args.has("--no-install")) {
    say("  … installing DeepSeek Harness (takes a few minutes the first time)");
    const installed = run("npm", [
      "install", "-g", "@deepseek-ai/dsh",
      "--allow-scripts=@deepseek-ai/dsh-subprocess-local,koffi,node-pty,@google/genai,protobufjs",
    ]);
    if (!installed) fail("Installing DeepSeek Harness failed. See the npm output above.");
  }
  if (!which("dsh")) fail("The dsh command isn't on PATH. Open a new terminal and run setup again with --no-install.");
  ok(`DeepSeek Harness ${capture("dsh", ["--version"]) || ""}`.trim());
}

// 5. Tailscale name (optional)
let tsName = null;
if (args.has("--tailscale")) {
  const status = capture("tailscale", ["status", "--json"]);
  try {
    tsName = JSON.parse(status).Self.DNSName.replace(/\.$/, "");
    ok(`Tailscale name ${tsName}`);
  } catch {
    fail("--tailscale was given but Tailscale isn't running or isn't signed in.");
  }
}

// 6. Output style: a less terse, general-purpose prompt used only by the DeepSeek agents
const styleSrc = path.join(ROOT, "paseo", "deepseek-open.md");
const styleDst = path.join(HOME, ".claude", "output-styles", "deepseek-open.md");
fs.mkdirSync(path.dirname(styleDst), { recursive: true });
fs.copyFileSync(styleSrc, styleDst);
const dsSettings = path.join(HOME, ".claude-deepseek", "settings.json");
writeJson(dsSettings, { outputStyle: "DeepSeek Open" });
ok("Installed the \"DeepSeek Open\" style for DeepSeek agents");

// 7. Paseo config: merge, don't replace
const paseoConfigPath = path.join(HOME, ".paseo", "config.json");
const cfg = readJson(paseoConfigPath, { version: 1 });
cfg.version ??= 1;
cfg.daemon ??= {};
cfg.daemon.listen = `127.0.0.1:${env.PASEO_PORT}`;
if (tsName) cfg.daemon.hostnames = [...new Set([...(cfg.daemon.hostnames || []), tsName])];
cfg.daemon.relay ??= { enabled: false };
cfg.features ??= {};
cfg.features.webUi = { ...(cfg.features.webUi || {}), enabled: true };
cfg.agents ??= {};
cfg.agents.providers ??= {};
cfg.agents.providers.deepseek = {
  extends: "claude",
  label: "DeepSeek",
  description: "Claude Code running on DeepSeek's API",
  command: [claude],
  env: {
    ANTHROPIC_BASE_URL: "https://api.deepseek.com/anthropic",
    ANTHROPIC_AUTH_TOKEN: env.DEEPSEEK_API_KEY,
    ANTHROPIC_MODEL: "deepseek-v4-pro",
    ANTHROPIC_SMALL_FAST_MODEL: "deepseek-flash",
    API_TIMEOUT_MS: "600000",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  },
  disallowedTools: ["WebSearch"],
  options: { extraArgs: { settings: dsSettings.replace(/\\/g, "/") } },
  models: [
    { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro", description: "Full model with reasoning", isDefault: true },
    { id: "deepseek-flash", label: "DeepSeek Flash", description: "Faster and cheaper, lighter model" },
  ],
};
writeJson(paseoConfigPath, cfg);
ok(`Added the DeepSeek provider to ${paseoConfigPath}`);

writeState({ ...state, tsName: tsName || state.tsName || null, harness: wantHarness });

if (args.has("--no-start")) {
  say("\nConfigured. Not starting anything (--no-start). Run: node scripts/start.mjs\n");
  process.exit(0);
}

// 8. Start everything
say("");
await import("./start.mjs");

// Restart Paseo so a daemon that was already running picks up the new config.
run("paseo", ["daemon", "restart"], { stdio: "ignore" });

// 9. Share on the tailnet
if (tsName) {
  say("  … sharing on your tailnet");
  const a = run("tailscale", ["serve", "--bg", "--https=443", `http://127.0.0.1:${env.CHAT_PORT}`], { stdio: "ignore" });
  const b = run("tailscale", ["serve", "--bg", "--https=8443", `http://127.0.0.1:${env.PASEO_PORT}`], { stdio: "ignore" });
  const c = wantHarness
    ? run("tailscale", ["serve", "--bg", "--https=10000", `http://127.0.0.1:${env.HARNESS_PORT}`], { stdio: "ignore" })
    : true;
  if (a && b && c) ok("Shared on the tailnet");
  else {
    warn("tailscale serve failed. If it printed a link about enabling Serve, open it, approve, and run setup again.");
    if (process.platform === "linux") warn("On Linux, also allow your user to manage Tailscale once:  sudo tailscale set --operator=$USER");
  }
}

// 10. Summary
say("\nDone.\n");
say(`  Web chat:     http://127.0.0.1:${env.CHAT_PORT}` + (tsName ? `   or   https://${tsName}` : ""));
say(`  Paseo (web):  http://127.0.0.1:${env.PASEO_PORT}` + (tsName ? `   or   https://${tsName}:8443` : ""));
if (tsName) say(`  Paseo app:    Settings → Add host → Direct connection → host ${tsName}, port 8443, SSL on`);
else say(`  Paseo app:    Settings → Add host → Direct connection → host 127.0.0.1, port ${env.PASEO_PORT}, SSL off (this computer only)`);
say("  In Paseo, start agents with provider \"DeepSeek\".");
if (wantHarness) {
  say(`  Harness:      http://127.0.0.1:${env.HARNESS_PORT}` + (tsName ? `   or   https://${tsName}:10000` : ""));
  say("                It needs a sign-in link, which changes each time it starts. Get it with:  node scripts/harness-link.mjs");
}
say("\n  To start everything automatically when you sign in:  node scripts/autostart.mjs install\n");

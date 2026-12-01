#!/usr/bin/env node
// Prints the DeepSeek Harness sign-in link. It changes every time the harness starts.
// Anyone with this link can control the harness, so don't share it.
import fs from "node:fs";
import path from "node:path";
import { LOG_DIR, readEnv, fail, say } from "./lib.mjs";

const env = readEnv();
let text = "";
try {
  text = fs.readFileSync(path.join(LOG_DIR, "harness.log"), "utf8");
} catch {
  fail("No harness log yet. Run node scripts/start.mjs (or setup with --harness) first.");
}
const matches = [...text.matchAll(/dsh web: (\S+)/g)];
if (!matches.length) fail("The harness hasn't printed its link yet. Wait a few seconds and try again, or check logs/harness.log.");

const url = new URL(matches.at(-1)[1]);
const token = url.searchParams.get("token");
const local = token ? `http://127.0.0.1:${env.HARNESS_PORT}/?token=${token}` : url.href;
say("");
if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") {
  say(`  From any device on your tailnet:  ${url.href}`);
}
say(`  On this computer:                 ${local}`);
say("\n  Keep this link private: it signs you in to the harness. Your browser stays signed in afterwards.\n");

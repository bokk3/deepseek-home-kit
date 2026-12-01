// DeepSeek web chat server. No dependencies; Node 20+.
// Serves index.html and proxies chat requests to DeepSeek, adding the API key on the
// server side so it never reaches the browser. Listens on 127.0.0.1 only by default;
// share it with `tailscale serve` (see README) rather than opening the port.

const http = require("http");
const fs = require("fs");
const path = require("path");
const { Readable } = require("stream");

const ENV_FILE = path.join(__dirname, "..", ".env");
const INDEX_FILE = path.join(__dirname, "index.html");
const API = "https://api.deepseek.com";
const MODELS = new Set(["deepseek-v4-pro", "deepseek-flash"]);
const ROLES = new Set(["system", "user", "assistant"]);

function readEnvFile() {
  const out = {};
  try {
    for (const line of fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"]*?)"?\s*$/);
      if (m) out[m[1]] = m[2];
    }
  } catch {}
  return out;
}

const startEnv = readEnvFile();
const PORT = Number(process.env.CHAT_PORT || startEnv.CHAT_PORT) || 8787;
const HOST = process.env.CHAT_HOST || startEnv.CHAT_HOST || "127.0.0.1";

// Read on every request so a changed key works without a restart.
function getKey() {
  return process.env.DEEPSEEK_API_KEY || readEnvFile().DEEPSEEK_API_KEY || null;
}

function sendJson(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
}

function readBody(req, limit = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error("too_large"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const FRIENDLY = {
  401: "DeepSeek rejected the API key. Check DEEPSEEK_API_KEY in the .env file.",
  402: "Your DeepSeek account is out of credit. Top up at platform.deepseek.com, then try again.",
  429: "DeepSeek is rate limiting requests. Wait a moment and try again.",
  500: "DeepSeek had a server error. Try again in a moment.",
  503: "DeepSeek is overloaded right now. Try again in a moment.",
};

async function upstreamError(r) {
  let detail = "";
  try {
    const j = await r.json();
    detail = (j && j.error && j.error.message) || "";
  } catch {}
  return FRIENDLY[r.status] || `DeepSeek returned an error (${r.status})${detail ? ": " + detail : "."}`;
}

const NO_KEY = "No API key found. Put DEEPSEEK_API_KEY=... in the .env file at the top of the kit folder.";

async function handleChat(req, res) {
  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch (e) {
    return sendJson(res, 400, { error: e.message === "too_large" ? "This conversation is too long to send." : "The request was not valid JSON." });
  }
  const model = MODELS.has(body.model) ? body.model : "deepseek-v4-pro";
  const messages = Array.isArray(body.messages)
    ? body.messages
        .filter((m) => m && ROLES.has(m.role) && typeof m.content === "string")
        .map((m) => ({ role: m.role, content: m.content }))
    : [];
  if (!messages.length) return sendJson(res, 400, { error: "There is no message to send." });

  const key = getKey();
  if (!key) return sendJson(res, 500, { error: NO_KEY });

  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableFinished) controller.abort();
  });

  let upstream;
  try {
    upstream = await fetch(API + "/chat/completions", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages, stream: true }),
      signal: controller.signal,
    });
  } catch (e) {
    if (e.name === "AbortError") return;
    return sendJson(res, 502, { error: "Could not reach DeepSeek. Check this computer's internet connection." });
  }
  if (!upstream.ok) return sendJson(res, upstream.status, { error: await upstreamError(upstream) });

  res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" });
  const stream = Readable.fromWeb(upstream.body);
  stream.on("error", () => res.end());
  stream.pipe(res);
}

async function handleBalance(res) {
  const key = getKey();
  if (!key) return sendJson(res, 500, { error: NO_KEY });
  try {
    const r = await fetch(API + "/user/balance", { headers: { Authorization: "Bearer " + key, Accept: "application/json" } });
    if (!r.ok) return sendJson(res, r.status, { error: await upstreamError(r) });
    sendJson(res, 200, await r.json());
  } catch {
    sendJson(res, 502, { error: "Could not reach DeepSeek." });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  try {
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
      return fs.createReadStream(INDEX_FILE).pipe(res);
    }
    if (req.method === "POST" && url.pathname === "/api/chat") return await handleChat(req, res);
    if (req.method === "GET" && url.pathname === "/api/balance") return await handleBalance(res);
    sendJson(res, 404, { error: "Not found" });
  } catch (e) {
    console.error(e);
    if (!res.headersSent) sendJson(res, 500, { error: "Unexpected server error." });
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`DeepSeek chat running at http://${HOST}:${PORT}`);
  console.log(getKey() ? "API key found" : "WARNING: no DEEPSEEK_API_KEY found");
});

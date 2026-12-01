# DeepSeek home kit

A private DeepSeek setup for your own computer, using **your own DeepSeek API key**:

- **Web chat** — a simple chat page for DeepSeek V4 Pro and Flash, with streaming replies, visible reasoning, a system prompt and your live balance. Your key stays on your computer; the browser never sees it.
- **Paseo + DeepSeek** — run coding agents on your computer and control them from your phone or a browser with [Paseo](https://paseo.sh). Agents use Claude Code as the "hands" (files, commands) and DeepSeek as the "brain", billed to your DeepSeek account. No Claude subscription needed.
- **Optional Tailscale sharing** — reach both from your phone or laptop anywhere, privately, over HTTPS.

Works on **Windows, macOS and Linux**. All commands below are the same on every system.

---

## 1. Install the prerequisites

| What | Why | How |
|---|---|---|
| **Node.js 20+** | runs everything here | https://nodejs.org (LTS) — check with `node --version` |
| **Claude Code** | the agent Paseo runs | Windows (PowerShell): `irm https://claude.ai/install.ps1 \| iex`<br>macOS / Linux: `curl -fsSL https://claude.ai/install.sh \| bash`<br>No Claude login needed. |
| **Tailscale** (optional) | access from your phone/laptop | https://tailscale.com/download — sign in on this computer and your phone |
| **DeepSeek API key** | pays for the model | https://platform.deepseek.com → API keys. Add some credit. |

Open a **new** terminal after installing, so PATH picks up the new commands.

## 2. Add your API key

```
cd deepseek-home-kit
```

Copy `.env.example` to `.env` (or just run setup once and it creates `.env` for you), then edit `.env`:

```
DEEPSEEK_API_KEY=sk-...your key...
```

`.env` is git-ignored. Never commit it or share it.

## 3. Run setup

Local access only (this computer):

```
node scripts/setup.mjs
```

Or, to also share it on your Tailscale network:

```
node scripts/setup.mjs --tailscale
```

Setup checks your key, installs the Paseo CLI, adds a **DeepSeek** provider to Paseo, and starts the web chat and Paseo. It's safe to run again; it merges into an existing Paseo config.

> **Tailscale "Serve" not enabled?** The first time, Tailscale may print a link asking you to enable Serve (and HTTPS) for your tailnet. Open it, approve, and run setup again.

## 4. Use it

| | On this computer | Over Tailscale (with `--tailscale`) |
|---|---|---|
| Web chat | http://127.0.0.1:8787 | `https://<computer>.<tailnet>.ts.net` |
| Paseo in a browser | http://127.0.0.1:6767 | `https://<computer>.<tailnet>.ts.net:8443` |

Setup prints the exact addresses at the end.

**Paseo phone app** (App Store / Google Play): Settings → **Add host** → **Direct connection**:

- With Tailscale: host `<computer>.<tailnet>.ts.net`, port `8443`, **SSL on**
- Same computer only: host `127.0.0.1`, port `6767`, SSL off

When starting an agent, choose provider **DeepSeek** and model **DeepSeek V4 Pro** (best) or **DeepSeek Flash** (faster, cheaper). Don't pick the plain "Claude" provider — that one wants a Claude account.

## 5. Start automatically

```
node scripts/autostart.mjs install      # start at sign-in
node scripts/autostart.mjs uninstall    # remove it
```

- **Windows:** a Task Scheduler task, "DeepSeek home kit".
- **macOS:** a LaunchAgent, `~/Library/LaunchAgents/com.deepseek-home-kit.plist`.
- **Linux:** a systemd user service, `deepseek-home-kit.service`. To start at boot without signing in: `sudo loginctl enable-linger $USER`.

It starts things when you **sign in**, not at the login screen. To start everything by hand any time: `node scripts/start.mjs` (it skips anything already running).

---

## Good to know

- **Where your key ends up:** in `.env` here, and in Paseo's config at `~/.paseo/config.json` (Paseo needs it there to launch agents). Both are plain text on your computer only.
- **Security:** Paseo agents can read, write and run anything your user account can. Only share Paseo on a Tailscale network you control. Don't expose these ports to the internet (no port forwarding, no Tailscale Funnel) — neither the chat nor Paseo has a password by default. You can add one to Paseo with `paseo daemon set-password`.
- **Less terse agents:** DeepSeek agents use a custom style, "DeepSeek Open" (`paseo/deepseek-open.md`, installed to `~/.claude/output-styles/`), so they answer fully instead of tersely. It only applies to the DeepSeek provider. Edit it in plain English to taste and rerun setup.
- **Web search is off** for DeepSeek agents (it fails through DeepSeek's API). **Images** probably aren't supported.
- **Reasoning:** both models reason by default through Claude Code; Paseo's thinking-level picker makes little difference and "off" isn't available for them.
- **Costs:** check usage at https://platform.deepseek.com. The chat page shows your balance in the header.
- **Ports in use?** Set `CHAT_PORT` / `PASEO_PORT` in `.env`.
- **Using the Paseo desktop app too?** It starts its own daemon. Run `paseo daemon stop` before opening it, and `node scripts/start.mjs` after closing it.

## Troubleshooting

| Problem | Fix |
|---|---|
| `paseo` not found after setup | Open a new terminal, then `node scripts/setup.mjs --no-install` |
| "Claude Code isn't installed" but it is | Set `CLAUDE_PATH` to the full path of the `claude` binary, then rerun setup |
| Chat says "out of credit" | Top up at platform.deepseek.com |
| Phone can't connect | Tailscale on on both devices? Rerun `node scripts/setup.mjs --tailscale` |
| Logs | `logs/` in this folder, and `~/.paseo/daemon.log` |

Tested on Windows 10 (setup, chat, Paseo provider, autostart). The macOS and Linux paths follow the same steps but haven't been run on those systems yet.

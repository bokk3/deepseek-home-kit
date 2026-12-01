#!/usr/bin/env node
// Start the web chat and Paseo automatically when you sign in.
//
//   node scripts/autostart.mjs install
//   node scripts/autostart.mjs uninstall
//
// Windows: a Task Scheduler task.  macOS: a LaunchAgent.  Linux: a systemd user service.
import fs from "node:fs";
import path from "node:path";
import { ROOT, HOME, IS_WIN, IS_MAC, run, ok, warn, fail, say } from "./lib.mjs";

const action = process.argv[2];
if (!["install", "uninstall"].includes(action)) fail("Usage: node scripts/autostart.mjs install|uninstall");

const NAME = "deepseek-home-kit";
const node = process.execPath;
const startScript = path.join(ROOT, "scripts", "start.mjs");
// Login items get a minimal PATH, so record the current one (it has npm's global bin for `paseo`).
const PATH = process.env.PATH || "";

if (IS_WIN) {
  const task = "DeepSeek home kit";
  if (action === "install") {
    const ps = [
      // Run node through a hidden PowerShell so no console window pops up at sign-in.
      `$cmd = "& '${node.replace(/'/g, "''''")}' '${startScript.replace(/'/g, "''''")}'"`,
      `$a = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -Command $cmd" -WorkingDirectory '${ROOT.replace(/'/g, "''")}'`,
      `$t = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\\$env:USERNAME"`,
      `$t.Delay = 'PT30S'`,
      `$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero)`,
      `Register-ScheduledTask -TaskName '${task}' -Action $a -Trigger $t -Settings $s -Force -Description 'Starts the DeepSeek web chat and Paseo at sign-in.' | Out-Null`,
    ].join("; ");
    if (!run("powershell", ["-NoProfile", "-Command", ps], { shell: false })) fail("Couldn't create the scheduled task.");
    ok(`Created Task Scheduler task "${task}" (runs 30 s after you sign in)`);
  } else {
    run("powershell", ["-NoProfile", "-Command", `Unregister-ScheduledTask -TaskName '${task}' -Confirm:$false`], { shell: false });
    ok(`Removed Task Scheduler task "${task}"`);
  }
} else if (IS_MAC) {
  const label = `com.${NAME}`;
  const plist = path.join(HOME, "Library", "LaunchAgents", `${label}.plist`);
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  if (action === "install") {
    fs.mkdirSync(path.dirname(plist), { recursive: true });
    fs.writeFileSync(
      plist,
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${label}</string>
  <key>ProgramArguments</key>
  <array><string>${esc(node)}</string><string>${esc(startScript)}</string></array>
  <key>WorkingDirectory</key><string>${esc(ROOT)}</string>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>${esc(PATH)}</string></dict>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>${esc(path.join(ROOT, "logs", "autostart.log"))}</string>
  <key>StandardErrorPath</key><string>${esc(path.join(ROOT, "logs", "autostart.log"))}</string>
</dict>
</plist>
`
    );
    run("launchctl", ["unload", plist], { stdio: "ignore" });
    if (!run("launchctl", ["load", "-w", plist])) fail("launchctl couldn't load the LaunchAgent.");
    ok(`Installed LaunchAgent ${plist}`);
  } else {
    run("launchctl", ["unload", "-w", plist], { stdio: "ignore" });
    fs.rmSync(plist, { force: true });
    ok("Removed the LaunchAgent");
  }
} else {
  const unitDir = path.join(HOME, ".config", "systemd", "user");
  const unit = path.join(unitDir, `${NAME}.service`);
  if (action === "install") {
    fs.mkdirSync(unitDir, { recursive: true });
    fs.writeFileSync(
      unit,
      `[Unit]
Description=DeepSeek web chat and Paseo
After=network-online.target

[Service]
Type=oneshot
RemainAfterExit=yes
WorkingDirectory=${ROOT}
Environment="PATH=${PATH}"
ExecStart="${node}" "${startScript}"

[Install]
WantedBy=default.target
`
    );
    run("systemctl", ["--user", "daemon-reload"]);
    if (!run("systemctl", ["--user", "enable", "--now", `${NAME}.service`])) fail("systemctl couldn't enable the service.");
    ok(`Installed systemd user service ${unit}`);
    say("    To also start at boot before anyone signs in, run:  sudo loginctl enable-linger $USER");
  } else {
    run("systemctl", ["--user", "disable", "--now", `${NAME}.service`], { stdio: "ignore" });
    fs.rmSync(unit, { force: true });
    run("systemctl", ["--user", "daemon-reload"]);
    ok("Removed the systemd user service");
  }
}

if (action === "install") warn("Autostart runs when you sign in, not at the login screen.");

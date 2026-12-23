import { randomInt } from "node:crypto";
import { URL } from "node:url";
import { setTimeout, clearTimeout } from "node:timers";
import process from "node:process";
import { app, BrowserWindow, dialog, shell } from "electron";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

let child, window, quitting = false;

function stop(message) {
  if (quitting) return;
  quitting = true;
  dialog.showErrorBox("Stock Desk", message);
  app.quit();
}

function show(port) {
  const address = "http://127.0.0.1:" + port;
  window = new BrowserWindow({
    width: 1440, height: 900, autoHideMenuBar: true, title: "Stock Desk",
    // A Mac shows the app's own icon and Windows the one in the .exe, in every size. Linux knows only this one.
    ...(process.platform === "linux" && { icon: join(import.meta.dirname, "icon.png") }),
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    const target = new URL(url);
    const localHelp = target.origin === address && ["/help.html", "/privacy.html"].includes(target.pathname);
    if (localHelp || target.protocol === "https:") void shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== address) event.preventDefault();
  });
  window.webContents.session.setPermissionRequestHandler((contents, permission, respond) => {
    respond(["notifications", "clipboard-sanitized-write"].includes(permission) &&
      contents === window.webContents && new URL(contents.getURL()).origin === address);
  });
  window.loadURL(address).catch(() => stop("Could not open the local page. Please restart Stock Desk."));
}

function start() {
  const data = app.getPath("userData");
  // Local storage (including screens) belongs to one origin. Keep its port across launches.
  const file = join(data, "server-port");
  const value = existsSync(file) ? readFileSync(file, "utf8").trim() : "";
  const saved = /^[1-9]\d{0,4}$/.test(value) && Number(value) <= 65535;
  const port = saved ? value : String(randomInt(20000, 30000));
  const env = { ELECTRON_RUN_AS_NODE: "1", HOST: "127.0.0.1", PORT: port, FIRST_PORT: saved ? "0" : "1", SEC: "0", DATA_DIR: join(data, "data") };
  for (const key of ["SystemRoot", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE", "LOCALAPPDATA",
    "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "NODE_USE_ENV_PROXY", "NODE_EXTRA_CA_CERTS"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  child = spawn(process.execPath, [join(import.meta.dirname, "src/server/start.mjs")], {
    env, cwd: data, stdio: ["ignore", "ignore", "inherit", "ipc"],
  });
  const timer = setTimeout(() => stop("The local server did not start. Please restart Stock Desk."), 30000);
  child.on("error", () => stop("Could not start the local server."));
  child.on("exit", () => stop("The local server stopped. Check that its port is available and restart Stock Desk."));
  child.once("message", port => {
    clearTimeout(timer);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) return stop("Invalid local port.");
    try {
      if (!saved) writeFileSync(file, String(port));
      show(port);
    } catch {
      stop("Could not open the window or save the local settings.");
    }
  });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => { quitting = true; child?.kill(); });
  app.whenReady().then(start).catch(() => stop("Could not initialize Stock Desk."));
}

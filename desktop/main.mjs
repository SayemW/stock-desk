import console from "node:console";
import { randomInt } from "node:crypto";
import { URL } from "node:url";
import { setTimeout, clearTimeout, setInterval } from "node:timers";
import process from "node:process";
import { app, BrowserWindow, dialog, ipcMain, Menu, net, Notification, shell } from "electron";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
import { BACK, BUSY, comesUp, INSTALLED, openNewest, READY, TRIAL } from "./launch.ts";
import { own, source } from "./built.ts";
import { makeLook } from "./look.ts";
import { door, nameOf, sendReport } from "./report.ts";
import { cameUp as hasComeUp, drop, setAside, settle } from "./set-aside.ts";
import { takeUpdate } from "./updates.ts";
import { chosen, highest } from "./versions.ts";

let child, window, shown = false, quitting = false, wentBack = false;
/** Closes a message that is still open: on a Mac the window it hangs on wouldn't close. */
const noMessage = new globalThis.AbortController();
const WENT_BACK = "The newest version of Stock Desk did not start, so this is the one before.";

// Without a source, as in all packages so far, it neither looks for versions nor opens another.
// Set by the version that opened this one, or that tries it out of sight.
const { [READY]: ready, [TRIAL]: trial, [BACK]: back, [INSTALLED]: installed = process.execPath } = process.env;
for (const name of [READY, TRIAL, BACK, INSTALLED]) delete process.env[name];
wentBack = back !== undefined;
const versions = () => join(app.getPath("userData"), "versions");
/** The folder among them that this one runs from; null for the installed one. */
function running() {
  if (!ready) return null;
  const [slot] = relative(realpathSync(versions()), realpathSync(import.meta.dirname)).split(sep);
  return slot.startsWith("version-") ? slot : null;
}
const SIX_HOURS = 6 * 60 * 60_000;

function stop(message) {
  if (quitting) return;
  quitting = true;
  // One that was opened by another leaves it to that one to go back.
  if (ready && !existsSync(ready) && !shown) return app.exit(1);
  dialog.showErrorBox("Stock Desk", message);
  app.quit();
}

function show(port) {
  const address = "http://127.0.0.1:" + port;
  window = new BrowserWindow({
    width: 1440, height: 900, autoHideMenuBar: true, title: "Stock Desk", show: !trial,
    // A Mac shows the app's own icon and Windows the one in the .exe, in every size. Linux knows only this one.
    ...(process.platform === "linux" && { icon: join(import.meta.dirname, "icon.png") }),
    // On Windows the spell checker would fetch its dictionaries from a Google server.
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, preload: join(import.meta.dirname, "preload.cjs") },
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
  window.webContents.once("did-finish-load", () => void cameUp());
  // Only from the page itself, at the top of its own window. What is sent along is looked at for a bug report alone.
  const answers = (word, answer) => ipcMain.handle(word, (event, given) => {
    const from = event.senderFrame;
    if (event.sender !== window.webContents || !from || from !== window.webContents.mainFrame || new URL(from.url).origin !== address) throw new Error("Not for this page");
    return answer(given);
  });
  // The look may take minutes, so the page asks how far it is.
  answers("update-look", () => { void updates.look(); return updates.howFar(); });
  answers("update-how-far", () => updates.howFar());
  answers("update-restart", () => restart());
  answers("report-open", () => ({ open: door !== null, name: nameOf(process.platform, app.getVersion()) }));
  answers("report-send", given => sendReport(door, given, net.fetch));
  window.loadURL(address + placeBefore()).catch(() => stop("Could not open the local page. Please restart Stock Desk."));
}

/** Its page is there: says so to whoever opened it, and looks for a newer version now and every six hours. */
async function cameUp() {
  // The page's own code has to have run, not only have arrived.
  const drawn = await window.webContents.executeJavaScript("Boolean(document.querySelector('#tree'))").catch(() => false);
  if (!drawn) return stop("The page did not start. Please restart Stock Desk.");
  // Once this is written, nothing puts older data in the place of what the person does from here on. If it can't be, it ends at once.
  const said = !ready || trial || !running() || await hasComeUp(versions(), running()).then(() => true, () => false);
  if (!said) return stop("Stock Desk could not write to its folder. Is the disk full?");
  shown = true;
  if (ready) writeFileSync(ready, "");
  if (trial) return app.quit();
  if (!source) return;
  // For a question of which version it was, and for the trial.
  writeFileSync(join(app.getPath("userData"), "opened-version"), app.getVersion());
  // Not before the window is there: without one to hang on, a message holds up the whole app on a Mac until it's answered.
  if (wentBack) dialog.showMessageBox(window, { message: WENT_BACK, signal: noMessage.signal }).catch(() => {});
  const newest = await chosen(versions()).catch(() => null);
  if (newest && basename(newest) !== running() && own < await highest(versions())) updates.waits();
  await updates.look();
  setInterval(updates.look, SIX_HOURS).unref();
}

/** The stock and day that were open when it was started anew, for that one start. */
const place = () => join(app.getPath("userData"), "reopen");
function placeBefore() {
  if (trial || !existsSync(place())) return "";
  const hash = readFileSync(place(), "utf8");
  rmSync(place(), { force: true });
  return /^#[\w.^%@-]{1,60}$/.test(hash) ? hash : "";
}

/** Opens the installed one again, as a person would, which opens the newest there is. Only where one is there already, taken and tried. */
function restart() {
  if (updates.howFar().what !== "ready" || quitting) return;
  writeFileSync(place(), new URL(window.webContents.getURL()).hash);
  app.relaunch({ execPath: existsSync(installed) ? installed : process.execPath, args: process.argv.slice(1) });
  app.quit();
}

/** A Mac has it under "About Stock Desk" too. What comes of it is said in the page's own menu. */
function macMenu() {
  const check = { label: "Check for Updates…", click: () => {
    void updates.look();
    window?.show();
    window?.webContents.executeJavaScript('document.querySelector("#more").showPopover()').catch(() => {});
  } };
  const own = ["services", "hide", "hideOthers", "unhide", "quit"].map(role => ({ role }));
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: "appMenu", submenu: [{ role: "about" }, ...(source ? [check] : []), { type: "separator" }, ...own] },
    ...["fileMenu", "editMenu", "viewMenu", "windowMenu"].map(role => ({ role })),
  ]));
}

const updates = makeLook({ version: app.getVersion(), looks: source !== null, take: async step => {
  const version = await takeUpdate({ folder: versions(), own, running: running() }, source, net.fetch, { step });
  if (version && Notification.isSupported()) new Notification({ title: "A new version of Stock Desk is ready", body: "It opens the next time you start the app." }).show();
  return version;
} });

/** On data that is still to be put back nothing may open: what the person did there would be lost the next time. */
async function settleOrEnd() {
  await settle(app.getPath("userData"), versions()).catch(error => {
    console.error("The data can't be put back:", error.message);
    dialog.showErrorBox("Stock Desk", "A new version did not start, and your lists could not be put back yet. A copy of them is kept. Please restart the computer and open Stock Desk again.");
    app.exit(1);
    // Ending takes a moment, in which nothing else may go on.
    return new Promise(() => {});
  });
}

/** Opens one of the versions. Before its first time the person's data is set aside, and put back if it doesn't come up. */
async function openSlot(slot) {
  const data = app.getPath("userData");
  try {
    // While this one still has the lock, nobody else writes.
    await setAside(data, versions(), slot);
  } catch (error) {
    console.error("Not opened for now:", error.message);
    return "not now";
  }
  process.env[INSTALLED] = installed;
  app.releaseSingleInstanceLock();
  const how = await comesUp(slot, process.argv.slice(1));
  if (how === "up") await drop(versions()).catch(error => console.error("The data set aside is still there:", error.message));
  if (how !== "failed") return how;
  // Only the one that has the lock may put data back. Where another start has taken it meanwhile, that one does.
  if (!app.requestSingleInstanceLock()) return "busy";
  await settleOrEnd();
  process.env[BACK] = "1";
  return how;
}

/** The installed version opens the newest one there is, and itself only where there's none or none comes up. */
async function open() {
  if (!source || ready) return start();
  // Also where none of them opens: the computer may have gone off while one was changing the data.
  await settleOrEnd();
  // The other one wants the same lock, by which there's only ever one window.
  const opened = await openNewest(versions(), own, openSlot).catch(error => {
    // Whatever is wrong with the stored ones, the installed one is the way back.
    console.error("Opened the installed version:", error.message);
    return "itself";
  });
  wentBack = opened === "went back";
  // Another start may have taken the lock meanwhile; that one opens the window then.
  if (opened === "opened" || !app.requestSingleInstanceLock()) {
    quitting = true;
    app.quit();
    return;
  }
  start();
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
  // Out of sight it's no first start that needs prices.
  if (trial) Object.assign(env, { BULK: "0", PUBLISHED: "0" });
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

if (!app.requestSingleInstanceLock()) app.exit(ready ? BUSY : 0);
else {
  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", () => { quitting = true; noMessage.abort(); child?.kill(); });
  app.whenReady().then(() => { if (process.platform === "darwin") macMenu(); }).then(open).catch(() => stop("Could not initialize Stock Desk."));
}

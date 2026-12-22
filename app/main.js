// Challenge Overlay — desktop app.
// Runs the local overlay server in the background, shows the control panel
// in its own window, and lives in the system tray while OBS reads the overlay.

const { app, BrowserWindow, Tray, Menu, dialog, clipboard, nativeImage, nativeTheme, shell } = require("electron");
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
// The rules of a challenge run, shared with the control panel and overlay.
const Shared = require("./web/shared.js");

// The port can be moved for testing, so a test copy can run beside the real app.
const PORT = Number(process.env.CHALLENGE_OVERLAY_PORT) || 8767;
const HOST = "127.0.0.1";
const BASE_URL = `http://${HOST}:${PORT}`;
const CONTROLS_URL = `${BASE_URL}/megapoc-controls.html`;
const OVERLAY_URL = `${BASE_URL}/megapoc-overlay.html`;
// Pages allowed to change data. Anything else (another website open in a
// browser, for example) is refused.
const TRUSTED_ORIGINS = [BASE_URL, `http://localhost:${PORT}`];

const WEB_DIR = path.join(__dirname, "web");
const ICON_PATH = path.join(__dirname, "icon.png");

const APP_NAME = "Challenge Overlay";
// The app's previous name; its settings are carried over on first run.
const OLD_APP_NAME = "Megapoc Overlay";

// Files the server is allowed to hand out. Anything else is a 404.
// The megapoc-* addresses are kept so existing OBS browser sources keep working.
const HTML = "text/html; charset=utf-8";
const JSON_TYPE = "application/json; charset=utf-8";
const PAGES = {
  "/": ["megapoc-controls.html", HTML],
  "/megapoc-controls.html": ["megapoc-controls.html", HTML],
  "/megapoc-overlay.html": ["megapoc-overlay.html", HTML],
  "/shared.js": ["shared.js", "text/javascript; charset=utf-8"]
};

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const BACKUP_INTERVAL_MS = 10 * 60 * 1000;
const BACKUPS_KEPT = 30;
const HISTORY_KEPT = 5000;
const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const startHidden = process.argv.includes("--hidden");

// For testing: keep all data in another folder instead of the real one.
if (process.env.CHALLENGE_OVERLAY_DATA) {
  app.setPath("userData", process.env.CHALLENGE_OVERLAY_DATA);
}

let statePath = "";
let profilesPath = "";
let historyPath = "";
let settingsPath = "";
// True when the app has never been used on this PC before.
let firstRun = false;
let backupsDir = "";
let lastBackupAt = 0;
let server = null;
let win = null;
let tray = null;
let quitting = false;
let trayHintShown = false;

// ---------- files ----------

function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function readJsonFile(file, fallback) {
  try {
    return JSON.parse(stripBom(fs.readFileSync(file, "utf8")));
  } catch {
    return fallback;
  }
}

function writeJsonFile(file, value) {
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), "utf8");
  fs.renameSync(tmp, file);
}

const isObject = value => Boolean(value) && typeof value === "object" && !Array.isArray(value);

function initStorage() {
  const dataDir = app.getPath("userData");
  statePath = path.join(dataDir, "state.json");
  profilesPath = path.join(dataDir, "profiles.json");
  historyPath = path.join(dataDir, "history.json");
  settingsPath = path.join(dataDir, "settings.json");
  backupsDir = path.join(dataDir, "backups");
  fs.mkdirSync(dataDir, { recursive: true });
  if (fs.existsSync(statePath)) return;

  // First run: carry settings over from the old app name if they exist.
  // Otherwise start empty and let the pages fill in their defaults.
  const oldState = readJsonFile(path.join(app.getPath("appData"), OLD_APP_NAME, "state.json"), null);
  firstRun = !isObject(oldState);
  writeJsonFile(statePath, isObject(oldState) ? oldState : {});
}

// ---------- app settings (the same for every profile) ----------

let darkMode = false;
// The newest version whose patch notes have been read.
let notesSeen = "";

const saveSettings = () => writeJsonFile(settingsPath, { darkMode, notesSeen });

// Also darkens what Windows draws: the title bar, menus and message boxes.
function applyDarkMode(on) {
  darkMode = on;
  nativeTheme.themeSource = on ? "dark" : "system";
  if (win) win.setBackgroundColor(windowColour());
}

const windowColour = () => (darkMode ? "#121214" : "#e7e7e7");

function loadSettings() {
  const settings = readJsonFile(settingsPath, null);
  applyDarkMode(Boolean(isObject(settings) && settings.darkMode));
  notesSeen = shortText(isObject(settings) && settings.notesSeen, 20);
  // Nothing is new to someone who has only just installed the app.
  if (firstRun) {
    notesSeen = app.getVersion();
    saveSettings();
  }
}

function handleSettings(body) {
  if (typeof body.darkMode === "boolean") applyDarkMode(body.darkMode);
  else if (body.notesSeen === true) notesSeen = app.getVersion();
  else return { ok: false, error: "Unknown request" };
  saveSettings();
  return { ok: true, darkMode };
}

// ---------- patch notes ----------
// web/patch-notes.json lists what changed in each version, newest first. The
// control panel shows the unread ones once, the first time it is opened after
// an update. A version with no entry shows nothing.

function newerVersion(a, b) {
  const parts = version => version.split("-")[0].split(".").map(Number);
  const [left, right] = [parts(a), parts(b)];
  const index = left.findIndex((part, n) => part !== (right[n] || 0));
  return index !== -1 && left[index] > (right[index] || 0);
}

function patchNotes() {
  const all = readJsonFile(path.join(WEB_DIR, "patch-notes.json"), []);
  // Someone who skipped a few updates gets all of them. With no record of what
  // was read (before 7.6.0), only the newest.
  const unread = notesSeen ? all.filter(entry => newerVersion(entry.version, notesSeen)) : all.slice(0, 1);
  return { ok: true, unread, latest: all.slice(0, 1) };
}

// ---------- state (the active profile) ----------

function currentState() {
  const state = readJsonFile(statePath, {});
  return isObject(state) ? state : {};
}

function writeState(state) {
  // Every so often, keep a copy of the state as it was before this change.
  if (Date.now() - lastBackupAt > BACKUP_INTERVAL_MS) backupNow("Automatic");
  writeJsonFile(statePath, state);
  announceChange();
}

// ---------- one-press actions (Stream Deck) ----------

// States from before recent actions, newest last, so a wrong press can be undone.
const UNDO_KEPT = 30;
let undoStack = [];

// An undo step is only safe while nothing else has changed the state since.
function undoAvailable() {
  const last = undoStack[undoStack.length - 1];
  return Boolean(last) && last.after === JSON.stringify(currentState());
}

function statusNow() {
  return {
    ok: true,
    app: APP_NAME,
    version: app.getVersion(),
    profile: loadProfiles().active,
    canUndo: undoAvailable(),
    // A newer version that is downloaded and waiting, or "" when there is none.
    update: updateReady,
    // True when running on a throwaway data folder, so tests can refuse to
    // touch a real setup.
    testMode: Boolean(process.env.CHALLENGE_OVERLAY_DATA),
    ...Shared.statusOf(Shared.normalizeState(currentState()))
  };
}

function logRun(state, details) {
  const completed = Shared.finishedRunList(state);
  const finished = Shared.everyMapDone(state);
  // A back-to-back round that was never started is not where the run ended.
  const started = !finished || Shared.repeatStarted(state) || Boolean(details.endedBy);
  const index = started ? Shared.currentMapIndex(state) : -1;
  return handleHistory({
    action: "add",
    run: {
      completed: completed.length,
      total: Shared.runTotal(state),
      finished,
      endedOn: index === -1 ? "" : state.maps[index].name,
      endedBy: details.endedBy,
      note: details.note,
      maps: completed
    }
  });
}

function handleAction(body) {
  const reply = (ok, message) => ({ ...statusNow(), ok, message });

  if (body.action === "show") {
    showWindow();
    return reply(true, "Controls opened");
  }

  if (body.action === "undo") {
    if (!undoAvailable()) {
      undoStack = [];
      return reply(false, "Nothing to undo");
    }
    writeState(JSON.parse(undoStack.pop().before));
    return reply(true, "Undone");
  }

  const state = Shared.normalizeState(currentState());
  const before = JSON.stringify(currentState());

  let result;
  if (body.action === "endRun") {
    // Logs the run to History, then starts a fresh one.
    logRun(state, { endedBy: shortText(body.ghost, 60), note: shortText(body.note, 300) });
    Shared.resetRun(state);
    result = { ok: true, message: "Run logged and reset" };
  } else {
    result = Shared.applyAction(state, body);
  }
  if (!result.ok) return reply(false, result.message);

  // Steps recorded before something else changed the state no longer apply.
  if (!undoAvailable()) undoStack = [];
  writeState(state);
  undoStack.push({ before, after: JSON.stringify(currentState()) });
  undoStack = undoStack.slice(-UNDO_KEPT);
  return reply(true, result.message);
}

// ---------- profiles ----------
// The active profile lives in state.json. The others wait in profiles.json.

function tidyName(name) {
  return String(name ?? "")
    .replace(/[\u0000-\u001f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 40);
}

const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

function loadProfiles() {
  const data = readJsonFile(profilesPath, null);
  const profiles = { active: "Default", saved: [] };
  if (isObject(data)) {
    if (tidyName(data.active)) profiles.active = tidyName(data.active);
    if (Array.isArray(data.saved)) {
      data.saved.forEach(entry => {
        const name = tidyName(entry && entry.name);
        if (!name || sameName(name, profiles.active)) return;
        if (profiles.saved.some(other => sameName(other.name, name))) return;
        profiles.saved.push({ name, state: isObject(entry.state) ? entry.state : {} });
      });
    }
  }
  return profiles;
}

function profileNames(profiles) {
  return [profiles.active, ...profiles.saved.map(entry => entry.name)]
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

function profileSummary(profiles) {
  return { ok: true, active: profiles.active, names: profileNames(profiles) };
}

function nameTaken(profiles, name) {
  return profileNames(profiles).some(other => sameName(other, name));
}

function uniqueName(profiles, name) {
  let candidate = name;
  for (let n = 2; nameTaken(profiles, candidate); n += 1) candidate = `${name} (${n})`;
  return candidate;
}

// Parks the active profile and makes another state the active one.
function activate(profiles, name, state, { keepCurrent = true } = {}) {
  if (keepCurrent) profiles.saved.push({ name: profiles.active, state: currentState() });
  profiles.saved = profiles.saved.filter(entry => !sameName(entry.name, name));
  profiles.active = name;
  writeJsonFile(profilesPath, profiles);
  writeState(state);
}

function handleProfiles(body) {
  const profiles = loadProfiles();
  const fail = error => ({ ok: false, error });
  const name = tidyName(body.name);

  switch (body.action) {
    case "switch": {
      const target = profiles.saved.find(entry => sameName(entry.name, name));
      if (!target) return fail("That profile no longer exists");
      activate(profiles, target.name, target.state);
      break;
    }
    case "create": {
      if (!name) return fail("Give the new profile a name");
      if (nameTaken(profiles, name)) return fail(`A profile called ${name} already exists`);
      activate(profiles, name, body.blank ? {} : currentState());
      break;
    }
    case "import": {
      if (!isObject(body.state)) return fail("That file is not a Challenge Overlay profile");
      activate(profiles, uniqueName(profiles, name || "Imported"), body.state);
      break;
    }
    case "rename": {
      if (!name) return fail("A profile needs a name");
      if (profiles.saved.some(entry => sameName(entry.name, name))) {
        return fail(`A profile called ${name} already exists`);
      }
      // Logged runs follow the profile to its new name.
      const oldName = profiles.active;
      const runs = loadHistory();
      runs.forEach(run => {
        if (sameName(String(run.profile ?? ""), oldName)) run.profile = name;
      });
      writeJsonFile(historyPath, runs);
      profiles.active = name;
      writeJsonFile(profilesPath, profiles);
      break;
    }
    case "delete": {
      if (!profiles.saved.length) return fail("This is the only profile, so it cannot be deleted");
      backupNow("Before deleting profile");
      const [next] = [...profiles.saved].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
      activate(profiles, next.name, next.state, { keepCurrent: false });
      break;
    }
    default:
      return fail("Unknown request");
  }
  return profileSummary(profiles);
}

// ---------- run history ----------

function loadHistory() {
  const runs = readJsonFile(historyPath, []);
  return Array.isArray(runs) ? runs : [];
}

const shortText = (value, max) => String(value ?? "").trim().slice(0, max);
const wholeNumber = value => Math.max(0, Math.round(Number(value) || 0));

function handleHistory(body) {
  let runs = loadHistory();

  if (body.action === "add" && isObject(body.run)) {
    const run = body.run;
    runs.push({
      id: crypto.randomUUID(),
      endedAt: new Date().toISOString(),
      profile: loadProfiles().active,
      completed: wholeNumber(run.completed),
      total: wholeNumber(run.total),
      finished: Boolean(run.finished),
      endedOn: shortText(run.endedOn, 60),
      endedBy: shortText(run.endedBy, 60),
      note: shortText(run.note, 300),
      maps: (Array.isArray(run.maps) ? run.maps : []).slice(0, 2000).map(map => ({
        name: shortText(map && map.name, 60),
        ghost: shortText(map && map.ghost, 60),
        bloodMoon: Boolean(map && map.bloodMoon)
      }))
    });
    runs = runs.slice(-HISTORY_KEPT);
  } else if (body.action === "delete") {
    runs = runs.filter(run => run.id !== body.id);
  } else if (body.action === "clear") {
    // Clears one profile's runs, or everything when no profile is named.
    const profile = tidyName(body.profile);
    runs = profile ? runs.filter(run => !sameName(String(run.profile ?? ""), profile)) : [];
  } else {
    return { ok: false, error: "Unknown request" };
  }

  writeJsonFile(historyPath, runs);
  return { ok: true, runs };
}

// ---------- backups ----------

const BACKUP_FILE = /^state-[0-9TZ-]+\.json$/;

function backupFiles() {
  try {
    return fs.readdirSync(backupsDir).filter(file => BACKUP_FILE.test(file)).sort().reverse();
  } catch {
    return [];
  }
}

function backupNow(reason) {
  lastBackupAt = Date.now();
  try {
    fs.mkdirSync(backupsDir, { recursive: true });
    const savedAt = new Date().toISOString();
    writeJsonFile(path.join(backupsDir, `state-${savedAt.replace(/[:.]/g, "-")}.json`), {
      savedAt,
      reason,
      profile: loadProfiles().active,
      state: currentState()
    });
    backupFiles().slice(BACKUPS_KEPT).forEach(file => fs.unlinkSync(path.join(backupsDir, file)));
  } catch {
    // A failed backup must never stop a save.
  }
}

function listBackups() {
  return backupFiles().map(file => {
    const backup = readJsonFile(path.join(backupsDir, file), {});
    const maps = isObject(backup.state) && Array.isArray(backup.state.maps) ? backup.state.maps : [];
    return {
      file,
      savedAt: String(backup.savedAt ?? ""),
      reason: String(backup.reason ?? ""),
      profile: String(backup.profile ?? ""),
      completed: Shared.completedCount({ ...backup.state, maps: maps.filter(isObject) }),
      total: maps.length ? Shared.runTotal({ ...backup.state, maps }) : 0
    };
  });
}

function handleBackups(body) {
  if (body.action === "create") {
    backupNow(shortText(body.reason, 60) || "Manual");
  } else if (body.action === "restore") {
    const file = String(body.file ?? "");
    if (!backupFiles().includes(file)) return { ok: false, error: "That backup no longer exists" };
    const backup = readJsonFile(path.join(backupsDir, file), null);
    if (!isObject(backup) || !isObject(backup.state)) return { ok: false, error: "That backup could not be read" };
    backupNow("Before restoring a backup");
    writeState(backup.state);
  } else {
    return { ok: false, error: "Unknown request" };
  }
  return { ok: true, backups: listBackups() };
}

// ---------- local server (what OBS talks to) ----------

// Overlays keep a connection open here and are told the moment state changes.
const listeners = new Set();

function openEventStream(req, res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-store",
    Connection: "keep-alive"
  });
  res.write(": connected\n\n");
  listeners.add(res);
  req.on("close", () => listeners.delete(res));
}

// The page that asked for the change being handled right now, if it said who
// it was. Sent along with the announcement so that page can ignore its own echo.
let changeSource = "";

function announceChange() {
  const message = `data: ${JSON.stringify({ source: changeSource })}\n\n`;
  for (const res of listeners) {
    try {
      res.write(message);
    } catch {
      listeners.delete(res);
    }
  }
}

function send(res, status, contentType, body) {
  res.writeHead(status, {
    "Content-Type": contentType,
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store"
  });
  res.end(body);
}

const sendJson = (res, status, value) => send(res, status, JSON_TYPE, JSON.stringify(value));

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", chunk => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on("error", reject);
    req.on("end", () => {
      if (size > MAX_BODY_BYTES) return reject(new Error("too big"));
      try {
        const value = JSON.parse(stripBom(Buffer.concat(chunks).toString("utf8")));
        if (!isObject(value)) throw new Error("not an object");
        resolve(value);
      } catch (error) {
        reject(error);
      }
    });
  });
}

const POST_ROUTES = {
  "/state": body => {
    writeState(body);
    return { ok: true };
  },
  "/profiles": handleProfiles,
  "/settings": handleSettings,
  "/history": handleHistory,
  "/backups": handleBackups,
  "/action": handleAction,
  "/update": handleUpdate
};

const GET_ROUTES = {
  "/state": () => currentState(),
  "/status": statusNow,
  "/patch-notes": patchNotes,
  "/profiles": () => profileSummary(loadProfiles()),
  "/history": () => ({ ok: true, runs: loadHistory() }),
  "/backups": () => ({ ok: true, backups: listBackups() })
};

async function handleRequest(req, res) {
  const pathname = (req.url || "/").split("?")[0];

  if (req.method === "POST" && POST_ROUTES[pathname]) {
    const origin = req.headers.origin;
    if (origin && !TRUSTED_ORIGINS.includes(origin)) {
      return sendJson(res, 403, { ok: false, error: "Not allowed" });
    }
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { ok: false, error: "Bad request" });
    }
    changeSource = String(req.headers["x-client"] ?? "").slice(0, 64);
    try {
      return sendJson(res, 200, POST_ROUTES[pathname](body));
    } finally {
      changeSource = "";
    }
  }

  if (req.method === "GET" && pathname === "/events") return openEventStream(req, res);
  if (req.method === "GET" && GET_ROUTES[pathname]) return sendJson(res, 200, GET_ROUTES[pathname]());

  if (req.method === "GET" && PAGES[pathname]) {
    const [file, contentType] = PAGES[pathname];
    let page = fs.readFileSync(path.join(WEB_DIR, file));
    if (darkMode && file === "megapoc-controls.html") {
      page = page.toString("utf8").replace("<html lang=\"en\">", "<html lang=\"en\" data-theme=\"dark\">");
    }
    return send(res, 200, contentType, page);
  }

  // The bundled fonts: /fonts/fonts.css and the font files it names.
  const font = /^\/fonts\/([A-Za-z0-9_-]+\.(css|woff2))$/.exec(pathname);
  if (req.method === "GET" && font) {
    const file = path.join(WEB_DIR, "fonts", font[1]);
    if (fs.existsSync(file)) {
      const contentType = font[2] === "css" ? "text/css; charset=utf-8" : "font/woff2";
      return send(res, 200, contentType, fs.readFileSync(file));
    }
  }

  send(res, 404, "text/plain; charset=utf-8", "Not found");
}

function startServer() {
  return new Promise((resolve, reject) => {
    server = http.createServer((req, res) => {
      handleRequest(req, res).catch(() => {
        if (!res.headersSent) sendJson(res, 500, { ok: false, error: "Something went wrong" });
        else res.end();
      });
    });
    server.once("error", reject);
    server.listen(PORT, HOST, () => resolve());
  });
}

// ---------- window ----------

function showWindow() {
  if (!win) return createWindow(true);
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createWindow(show) {
  win = new BrowserWindow({
    width: 1340,
    height: 940,
    minWidth: 520,
    minHeight: 480,
    show: false,
    title: APP_NAME,
    icon: ICON_PATH,
    backgroundColor: windowColour(),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.setMenuBarVisibility(false);
  win.loadURL(CONTROLS_URL);

  if (show) win.once("ready-to-show", () => win.show());

  // Keep the page title from replacing the window title.
  win.on("page-title-updated", event => event.preventDefault());

  // Never navigate the control window away, and open any links in the real browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith(BASE_URL)) event.preventDefault();
  });

  // Closing the window keeps the overlay running in the tray.
  win.on("close", event => {
    if (quitting) return;
    event.preventDefault();
    win.hide();
    if (!trayHintShown && tray) {
      trayHintShown = true;
      tray.displayBalloon({
        title: `${APP_NAME} is still running`,
        content: "The OBS overlay stays live. Right-click the tray icon and choose Quit to close it completely."
      });
    }
  });

  win.on("closed", () => {
    win = null;
  });
}

// ---------- updates ----------
// The installed app looks on GitHub Releases for a newer version. One that is
// found downloads quietly in the background and is never installed mid-stream:
// it goes in the next time the app is quit, or when "Restart to update" is
// chosen from the tray.

let updater = null;
// The version that has been downloaded and is waiting to be installed.
let updateReady = "";
// True while a check was asked for from the tray, so its result gets a message.
let manualCheck = false;

function trayNote(title, content) {
  if (tray) tray.displayBalloon({ title, content });
}

function checkForUpdates(manual) {
  if (!updater) return;
  if (updateReady) {
    if (manual) trayNote(`Version ${updateReady} is ready`, "Choose Restart to update from this menu to install it.");
    return;
  }
  manualCheck = manual;
  updater.checkForUpdates().catch(() => {});
}

function startUpdates() {
  if (process.env.CHALLENGE_OVERLAY_DATA) {
    // A test copy never updates, but it can pretend a version is waiting so
    // the control panel's banner can be checked.
    updateReady = shortText(process.env.CHALLENGE_OVERLAY_FAKE_UPDATE, 20);
    return;
  }
  // Only the installed app updates itself, never a dev run.
  if (!app.isPackaged) return;
  try {
    updater = require("electron-updater").autoUpdater;
  } catch {
    return;
  }

  updater.on("update-available", info => {
    if (manualCheck) trayNote("Update found", `Version ${info.version} is downloading in the background.`);
    manualCheck = false;
  });
  updater.on("update-not-available", () => {
    if (manualCheck) trayNote("You have the newest version", `${APP_NAME} ${app.getVersion()} is up to date.`);
    manualCheck = false;
  });
  updater.on("update-downloaded", info => {
    updateReady = info.version;
    if (tray) tray.setContextMenu(buildTrayMenu());
    // Open control panels look again and show their banner.
    announceChange();
    trayNote(
      `Version ${info.version} is ready`,
      "It installs the next time you quit. To update now, use the button in the controls or the tray menu."
    );
  });
  // Being offline is not worth interrupting anyone for, unless they asked.
  updater.on("error", () => {
    if (manualCheck) trayNote("Could not check for updates", "Check your internet connection and try again.");
    manualCheck = false;
  });

  checkForUpdates(false);
  setInterval(() => checkForUpdates(false), UPDATE_CHECK_INTERVAL_MS);
}

function restartToUpdate() {
  quitting = true;
  // Installs without questions, then opens the app again.
  updater.quitAndInstall(true, true);
}

// The control panel's "Restart and update" button.
function handleUpdate(body) {
  if (body.action !== "install") return { ok: false, error: "Unknown request" };
  if (!updater || !updateReady) return { ok: false, error: "No update is ready to install" };
  // Answer the page first, then restart.
  setTimeout(restartToUpdate, 300);
  return { ok: true };
}

// ---------- tray ----------

function buildTrayMenu() {
  const items = [
    { label: "Open controls", click: showWindow },
    {
      label: "Copy OBS overlay URL",
      click: () => clipboard.writeText(OVERLAY_URL)
    },
    {
      label: "Open settings folder",
      click: () => shell.showItemInFolder(statePath)
    },
    { type: "separator" }
  ];

  // Auto-start only makes sense for the installed exe, not a dev run.
  if (app.isPackaged) {
    items.push({
      label: "Start with Windows",
      type: "checkbox",
      checked: app.getLoginItemSettings({ args: ["--hidden"] }).openAtLogin,
      click: item => {
        app.setLoginItemSettings({ openAtLogin: item.checked, args: ["--hidden"] });
      }
    });
    if (updateReady) {
      items.push({ label: `Restart to update to ${updateReady}`, click: restartToUpdate });
    } else if (updater) {
      items.push({ label: "Check for updates", click: () => checkForUpdates(true) });
    }
    items.push({ type: "separator" });
  }

  items.push({ label: `Version ${app.getVersion()}`, enabled: false });
  items.push({
    label: "Quit",
    click: () => {
      quitting = true;
      app.quit();
    }
  });
  return Menu.buildFromTemplate(items);
}

function createTray() {
  const image = nativeImage.createFromPath(ICON_PATH).resize({ width: 32, height: 32 });
  tray = new Tray(image);
  tray.setToolTip(`${APP_NAME} — running`);
  tray.setContextMenu(buildTrayMenu());
  tray.on("click", showWindow);
}

// ---------- app lifecycle ----------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", showWindow);

  app.whenReady().then(async () => {
    app.setAppUserModelId("com.challenge.overlay");
    initStorage();
    loadSettings();

    try {
      await startServer();
    } catch (error) {
      const inUse = error && error.code === "EADDRINUSE";
      dialog.showErrorBox(
        `${APP_NAME} could not start`,
        inUse
          ? `Port ${PORT} is already in use.\n\nAnother copy of ${APP_NAME}, or another program, is using it. Close that program, then start ${APP_NAME} again.`
          : `The overlay server could not start.\n\n${error && error.message ? error.message : error}`
      );
      quitting = true;
      app.quit();
      return;
    }

    // Before the tray, so its menu knows whether updates are switched on.
    startUpdates();
    createTray();
    createWindow(!startHidden);
  });

  // Stay alive in the tray when the window is closed.
  app.on("window-all-closed", () => {});

  app.on("before-quit", () => {
    quitting = true;
    if (server) server.close();
  });
}

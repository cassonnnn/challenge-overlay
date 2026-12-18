// Challenge Overlay — Stream Deck plugin.
// Talks to the Challenge Overlay app running on this PC and turns its
// one-press actions into keys and a dial.

import http from "node:http";
import streamDeck, { SingletonAction } from "@elgato/streamdeck";

const PLUGIN_ID = "com.challenge-overlay.controls";
const APP_HOST = "127.0.0.1";
const APP_PORT = 8767;
const AUTO = "auto"; // the "pick a ghost for me" choice in a ghost key's settings
const HOLD_MS = 800; // how long End run must be held

// ---------- link to the app ----------

function request(method, path, body) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const req = http.request(
      {
        host: APP_HOST,
        port: APP_PORT,
        path,
        method,
        timeout: 3000,
        headers: data ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } : {}
      },
      res => {
        const chunks = [];
        res.on("data", chunk => chunks.push(chunk));
        res.on("end", () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
          } catch (error) {
            reject(error);
          }
        });
      }
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

// The parts of the app's reply that describe the run, without the per-request bits.
function pickStatus(data) {
  if (!data || typeof data.completed !== "number") return null;
  return {
    title: String(data.title ?? ""),
    best: String(data.best ?? ""),
    completed: data.completed,
    total: Number(data.total) || 0,
    finished: Boolean(data.finished),
    currentMap: String(data.currentMap ?? ""),
    bloodMoon: Boolean(data.bloodMoon),
    canUndo: Boolean(data.canUndo),
    ghosts: Array.isArray(data.ghosts) ? data.ghosts.map(String) : []
  };
}

const app = {
  // The run as the app last described it; null while the app is not running.
  status: null,
  // The last ghost list seen, so keys keep their names while the app is closed.
  ghosts: [],

  set(status) {
    const changed = JSON.stringify(status) !== JSON.stringify(this.status);
    this.status = status;
    if (status) this.ghosts = status.ghosts;
    if (changed) redrawAll();
  },

  async refresh() {
    try {
      this.set(pickStatus(await request("GET", "/status")));
    } catch {
      this.set(null);
    }
  },

  // Runs one action in the app. Always resolves; `ok` says whether it worked.
  async send(action, extra = {}) {
    try {
      const reply = await request("POST", "/action", { action, ...extra });
      this.set(pickStatus(reply));
      return { ok: Boolean(reply.ok), message: String(reply.message ?? "") };
    } catch {
      this.set(null);
      return { ok: false, message: "Challenge Overlay is not running" };
    }
  },

  // Keeps a connection open to the app, which announces every change the
  // moment it happens. If the app is closed, keeps trying to reconnect.
  listen() {
    const retry = () => {
      this.set(null);
      setTimeout(() => this.listen(), 2000);
    };
    const req = http.get({ host: APP_HOST, port: APP_PORT, path: "/events" }, res => {
      if (res.statusCode !== 200) {
        res.resume();
        return retry();
      }
      this.refresh();
      res.on("data", chunk => {
        if (chunk.toString("utf8").includes("data:")) this.refresh();
      });
      res.on("end", retry);
      res.on("error", () => {});
    });
    req.on("error", retry);
  }
};

// ---------- drawing ----------

const COLOURS = {
  tile: "#17171c",
  text: "#ffffff",
  dim: "#6d6d78",
  green: "#00ed00",
  cyan: "#00d7ff",
  yellow: "#fff000",
  red: "#ff2a2a"
};

const escapeXml = text => String(text)
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;");

const asImage = svg => `data:image/svg+xml,${encodeURIComponent(svg)}`;

// Largest font size at which `text` fits in `width`, for a bold sans font.
function fitSize(text, width, largest) {
  const length = Math.max(1, String(text).length);
  return Math.max(9, Math.min(largest, Math.floor(width / (length * 0.56))));
}

// Splits a name over up to two lines at a space, as evenly as possible.
function splitLines(text) {
  const words = String(text).trim().split(/\s+/);
  if (words.length < 2) return [words[0] || ""];
  let best = [text];
  let bestLongest = Infinity;
  for (let i = 1; i < words.length; i += 1) {
    const pair = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
    const longest = Math.max(pair[0].length, pair[1].length);
    if (longest < bestLongest) {
      best = pair;
      bestLongest = longest;
    }
  }
  return best;
}

function textBlock(lines, { width, centreX, centreY, largest, colour, weight = 700 }) {
  const size = Math.min(...lines.map(line => fitSize(line, width, largest)));
  const gap = size * 1.12;
  const first = centreY - ((lines.length - 1) * gap) / 2;
  return lines
    .map((line, i) =>
      `<text x="${centreX}" y="${first + i * gap}" font-family="Arial, Helvetica, sans-serif" font-size="${size}" font-weight="${weight}" fill="${colour}" text-anchor="middle" dominant-baseline="central">${escapeXml(line)}</text>`)
    .join("");
}

// A 144 x 144 key. `rows` are stacked text rows: { text, colour, largest, share }.
function keyImage(rows, { background = COLOURS.tile, bar = "" } = {}) {
  const shown = rows.filter(row => row && row.text);
  const totalShare = shown.reduce((sum, row) => sum + (row.share || 1), 0) || 1;
  const top = 14;
  const height = bar ? 108 : 116;
  let y = top;
  const body = shown
    .map(row => {
      const band = (height * (row.share || 1)) / totalShare;
      const block = textBlock(row.lines || [row.text], {
        width: 126,
        centreX: 72,
        centreY: y + band / 2,
        largest: row.largest || 30,
        colour: row.colour || COLOURS.text,
        weight: row.weight
      });
      y += band;
      return block;
    })
    .join("");
  const stripe = bar ? `<rect x="14" y="128" width="116" height="6" rx="3" fill="${bar}"/>` : "";
  return asImage(
    `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" fill="${background}"/>${body}${stripe}</svg>`);
}

// The 200 x 100 slice of the touch strip above a dial.
function stripImage({ top, topColour, main, mainColour, hint }) {
  const lines = splitLines(main);
  return asImage(
    `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><rect width="200" height="100" fill="${COLOURS.tile}"/>` +
    textBlock([top], { width: 184, centreX: 100, centreY: 15, largest: 15, colour: topColour, weight: 600 }) +
    textBlock(lines, { width: 184, centreX: 100, centreY: 52, largest: lines.length > 1 ? 24 : 30, colour: mainColour }) +
    textBlock([hint], { width: 184, centreX: 100, centreY: 89, largest: 12, colour: COLOURS.dim, weight: 400 }) +
    "</svg>");
}

// ---------- actions ----------

// Base for every key: remembers which keys are on screen and redraws them
// whenever the run changes.
class OverlayKey extends SingletonAction {
  onWillAppear(ev) {
    return this.draw(ev.action);
  }

  drawAll() {
    this.actions.forEach(action => {
      this.draw(action).catch(() => {});
    });
  }

  // Shows the app's answer on the key that was pressed.
  async press(action, name, extra) {
    const result = await app.send(name, extra);
    await (result.ok ? action.showOk() : action.showAlert());
    return result;
  }

  async draw() {}
}

// One ghost per key. Pressing it sets that ghost on the map being played.
class GhostKey extends OverlayKey {
  manifestId = `${PLUGIN_ID}.ghost`;
  // Settings of each ghost key on screen, by action id.
  settings = new Map();

  // Which page of the ghost list each Stream Deck is showing, by device id.
  // A deck with fewer ghost keys than ghosts pages through the list with the
  // "More ghosts" key.
  pageOf = new Map();

  // Works out which ghost each key shows, and how many pages each deck has.
  // A key with a ghost chosen in its settings keeps it. On each deck the rest
  // fill in from the app's ghost list in reading order (left to right, top to
  // bottom), skipping ghosts pinned to a key, one page of the list at a time.
  layout() {
    const chosen = new Map();
    const pinned = new Set();
    const openByDevice = new Map();
    this.actions.forEach(action => {
      if (!action.isKey()) return;
      const ghost = String(this.settings.get(action.id)?.ghost ?? "");
      if (ghost && ghost !== AUTO) {
        chosen.set(action.id, ghost);
        pinned.add(ghost.toLowerCase());
      } else {
        const deviceId = action.device.id;
        if (!openByDevice.has(deviceId)) openByDevice.set(deviceId, []);
        openByDevice.get(deviceId).push(action);
      }
    });

    const pool = app.ghosts.filter(name => !pinned.has(name.toLowerCase()));
    const pages = new Map();
    openByDevice.forEach((keys, deviceId) => {
      keys.sort((a, b) => {
        const atA = a.coordinates || { row: 99, column: 99 };
        const atB = b.coordinates || { row: 99, column: 99 };
        return atA.row - atB.row || atA.column - atB.column;
      });
      const count = Math.max(1, Math.ceil(pool.length / keys.length));
      const page = (this.pageOf.get(deviceId) || 0) % count;
      this.pageOf.set(deviceId, page);
      keys.forEach((action, index) => chosen.set(action.id, pool[page * keys.length + index] || ""));
      pages.set(deviceId, { page: page + 1, count });
    });
    return { chosen, pages };
  }

  assignments() {
    return this.layout().chosen;
  }

  // Page shown on a deck, as { page, count }, both starting from 1.
  pageInfo(deviceId) {
    return this.layout().pages.get(deviceId) || { page: 1, count: 1 };
  }

  // Moves a deck to its next page of ghosts, wrapping back to the first.
  nextPage(deviceId) {
    const { page, count } = this.pageInfo(deviceId);
    this.pageOf.set(deviceId, page % count);
    this.drawAll();
  }

  onWillAppear(ev) {
    this.settings.set(ev.action.id, ev.payload.settings || {});
    // One key arriving can shift which ghost the others show.
    this.drawAll();
  }

  onWillDisappear(ev) {
    this.settings.delete(ev.action.id);
    this.drawAll();
  }

  onDidReceiveSettings(ev) {
    this.settings.set(ev.action.id, ev.payload.settings || {});
    this.drawAll();
  }

  // Fills the ghost list in the key's settings panel.
  onSendToPlugin(ev) {
    if (ev.payload?.event !== "getGhosts") return;
    return streamDeck.ui.sendToPropertyInspector({
      event: "getGhosts",
      items: [
        { label: "Automatic (fills in by position)", value: AUTO },
        ...app.ghosts.map(name => ({ label: name, value: name }))
      ]
    });
  }

  drawAll() {
    const chosen = this.assignments();
    this.actions.forEach(action => {
      if (action.isKey()) this.drawKey(action, chosen.get(action.id) || "").catch(() => {});
    });
    // The number of pages depends on how many ghost keys are on screen.
    moreGhostsKey.drawAll();
  }

  draw(action) {
    return this.drawKey(action, this.assignments().get(action.id) || "");
  }

  drawKey(action, ghost) {
    if (!ghost) {
      // A spare key on the last page stays blank. With no list at all, say why.
      return action.setImage(keyImage(app.ghosts.length ? [] : [{ text: "No ghosts", colour: COLOURS.dim, largest: 20 }]));
    }
    const ready = app.status && !app.status.finished;
    return action.setImage(keyImage(
      [{ text: ghost, lines: splitLines(ghost), colour: ready ? COLOURS.text : COLOURS.dim, largest: 30 }],
      { bar: ready ? COLOURS.green : "" }));
  }

  async onKeyDown(ev) {
    const ghost = this.assignments().get(ev.action.id);
    if (!ghost) return ev.action.showAlert();
    const result = await this.press(ev.action, "ghost", { name: ghost });
    // Next map: start again from the first page of ghosts.
    if (result.ok && this.pageOf.get(ev.action.device.id)) {
      this.pageOf.set(ev.action.device.id, 0);
      this.drawAll();
    }
  }
}

// Shows the next page of ghosts on decks with fewer ghost keys than ghosts.
class MoreGhostsKey extends OverlayKey {
  manifestId = `${PLUGIN_ID}.more`;

  draw(action) {
    const { page, count } = ghostKey.pageInfo(action.device.id);
    const colour = count > 1 ? COLOURS.text : COLOURS.dim;
    return action.setImage(keyImage([
      { text: "More", colour, largest: 28 },
      { text: "ghosts", colour, largest: 28 },
      { text: `${page}/${count}`, colour: count > 1 ? COLOURS.cyan : COLOURS.dim, largest: 20, share: 0.8 }
    ]));
  }

  onKeyDown(ev) {
    ghostKey.nextPage(ev.action.device.id);
  }
}

// Shows the map being played and the progress. Pressing it opens the controls.
class StatusKey extends OverlayKey {
  manifestId = `${PLUGIN_ID}.status`;

  draw(action) {
    const status = app.status;
    if (!status) {
      return action.setImage(keyImage([
        { text: "Overlay", colour: COLOURS.dim, largest: 24 },
        { text: "not running", colour: COLOURS.dim, largest: 18 }
      ]));
    }
    return action.setImage(keyImage([
      status.finished
        ? { text: "All done", colour: COLOURS.green, largest: 26 }
        : { text: status.currentMap, lines: splitLines(status.currentMap), colour: status.bloodMoon ? COLOURS.red : COLOURS.green, largest: 26, share: 1.3 },
      { text: `${status.completed}/${status.total}`, colour: COLOURS.cyan, largest: 34, share: 1.1 },
      { text: `Best ${status.best}`, colour: COLOURS.yellow, largest: 17, share: 0.7 }
    ]));
  }

  onKeyDown(ev) {
    return this.press(ev.action, "show");
  }
}

// Marks the map being played as a Blood Moon, or clears it.
class BloodMoonKey extends OverlayKey {
  manifestId = `${PLUGIN_ID}.bloodmoon`;

  draw(action) {
    const on = Boolean(app.status?.bloodMoon);
    const ready = app.status && !app.status.finished;
    return action.setImage(keyImage(
      [
        { text: "Blood", colour: on ? COLOURS.text : ready ? COLOURS.red : COLOURS.dim, largest: 30 },
        { text: "Moon", colour: on ? COLOURS.text : ready ? COLOURS.red : COLOURS.dim, largest: 30 },
        { text: on ? "ON" : "off", colour: on ? COLOURS.text : COLOURS.dim, largest: 18, share: 0.7 }
      ],
      { background: on ? "#a80f0f" : COLOURS.tile }));
  }

  onKeyDown(ev) {
    return this.press(ev.action, "bloodMoon");
  }
}

// Reverses the last Stream Deck press.
class UndoKey extends OverlayKey {
  manifestId = `${PLUGIN_ID}.undo`;

  draw(action) {
    return action.setImage(keyImage([
      { text: "Undo", colour: app.status?.canUndo ? COLOURS.text : COLOURS.dim, largest: 34 }
    ]));
  }

  onKeyDown(ev) {
    return this.press(ev.action, "undo");
  }
}

// Shuffles the maps that are not completed yet.
class ShuffleKey extends OverlayKey {
  manifestId = `${PLUGIN_ID}.shuffle`;

  draw(action) {
    const colour = app.status ? COLOURS.text : COLOURS.dim;
    return action.setImage(keyImage([
      { text: "Random", colour, largest: 28 },
      { text: "maps", colour, largest: 28 }
    ]));
  }

  onKeyDown(ev) {
    return this.press(ev.action, "shuffle");
  }
}

// Logs the run to History and starts a fresh one. Must be held, so a brush
// against the key mid-game cannot wipe the run.
class EndRunKey extends OverlayKey {
  manifestId = `${PLUGIN_ID}.endrun`;
  timers = new Map();
  hints = new Map();

  draw(action) {
    const colour = app.status ? COLOURS.text : COLOURS.dim;
    return action.setImage(keyImage([
      { text: "End run", colour, largest: 28, share: 1.4 },
      { text: "hold to confirm", colour: COLOURS.dim, largest: 14, share: 0.6, weight: 400 }
    ]));
  }

  onKeyDown(ev) {
    const { action } = ev;
    clearTimeout(this.timers.get(action.id));
    this.timers.set(action.id, setTimeout(() => {
      this.timers.delete(action.id);
      this.press(action, "endRun", { note: "Ended from Stream Deck" }).catch(() => {});
    }, HOLD_MS));
  }

  async onKeyUp(ev) {
    const { action } = ev;
    if (!this.timers.has(action.id)) return; // held long enough: already done
    clearTimeout(this.timers.get(action.id));
    this.timers.delete(action.id);

    // Let go too soon: say so on the key for a moment.
    await action.setImage(keyImage([{ text: "Hold", colour: COLOURS.yellow, largest: 34 }, { text: "to end run", colour: COLOURS.yellow, largest: 16, share: 0.6 }]));
    clearTimeout(this.hints.get(action.id));
    this.hints.set(action.id, setTimeout(() => this.draw(action).catch(() => {}), 1200));
  }

  onWillDisappear(ev) {
    clearTimeout(this.timers.get(ev.action.id));
    clearTimeout(this.hints.get(ev.action.id));
    this.timers.delete(ev.action.id);
    this.hints.delete(ev.action.id);
  }
}

// A dial: turn to scroll through the ghosts, press (or tap the strip) to set
// the one shown on the map being played.
class GhostDial extends SingletonAction {
  manifestId = `${PLUGIN_ID}.dial`;
  // Position in the ghost list for each dial on screen, by action id.
  positions = new Map();
  flashes = new Map();

  selected(action) {
    const ghosts = app.ghosts;
    if (!ghosts.length) return "";
    const index = this.positions.get(action.id) || 0;
    return ghosts[((index % ghosts.length) + ghosts.length) % ghosts.length];
  }

  draw(action, flash = "") {
    if (!action.isDial()) return Promise.resolve();
    const status = app.status;
    const ghost = this.selected(action);
    let picture;
    if (!status) {
      picture = { top: "Challenge Overlay", topColour: COLOURS.dim, main: "Not running", mainColour: COLOURS.dim, hint: "Open the app to use this dial" };
    } else if (flash) {
      picture = { top: flash, topColour: COLOURS.green, main: ghost, mainColour: COLOURS.green, hint: "Set" };
    } else if (status.finished) {
      picture = { top: "All maps completed", topColour: COLOURS.green, main: `${status.completed}/${status.total}`, mainColour: COLOURS.cyan, hint: `Best ${status.best}` };
    } else {
      picture = { top: status.currentMap, topColour: status.bloodMoon ? COLOURS.red : COLOURS.green, main: ghost || "No ghosts", mainColour: COLOURS.text, hint: "Turn to choose, press to set" };
    }
    return action.setFeedback({ "full-canvas": stripImage(picture) });
  }

  drawAll() {
    this.actions.forEach(action => {
      this.draw(action).catch(() => {});
    });
  }

  onWillAppear(ev) {
    if (!this.positions.has(ev.action.id)) this.positions.set(ev.action.id, 0);
    return this.draw(ev.action);
  }

  onWillDisappear(ev) {
    clearTimeout(this.flashes.get(ev.action.id));
    this.flashes.delete(ev.action.id);
  }

  onDialRotate(ev) {
    this.positions.set(ev.action.id, (this.positions.get(ev.action.id) || 0) + ev.payload.ticks);
    return this.draw(ev.action);
  }

  async confirm(action) {
    const ghost = this.selected(action);
    const map = app.status?.currentMap || "";
    if (!ghost) return action.showAlert();
    const result = await app.send("ghost", { name: ghost });
    if (!result.ok) return action.showAlert();

    // Show what was set for a moment, then go back to the live view.
    await this.draw(action, map);
    clearTimeout(this.flashes.get(action.id));
    this.flashes.set(action.id, setTimeout(() => this.draw(action).catch(() => {}), 1200));
  }

  onDialDown(ev) {
    return this.confirm(ev.action);
  }

  onTouchTap(ev) {
    return this.confirm(ev.action);
  }
}

// ---------- start up ----------

const ghostKey = new GhostKey();
const moreGhostsKey = new MoreGhostsKey();

const actions = [
  ghostKey,
  moreGhostsKey,
  new StatusKey(),
  new BloodMoonKey(),
  new UndoKey(),
  new ShuffleKey(),
  new EndRunKey(),
  new GhostDial()
];

function redrawAll() {
  actions.forEach(action => action.drawAll());
}

actions.forEach(action => streamDeck.actions.registerAction(action));
streamDeck.connect().then(() => app.listen());

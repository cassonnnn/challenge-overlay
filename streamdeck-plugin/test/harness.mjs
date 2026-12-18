// Plays the part of the Stream Deck app: starts the plugin, puts keys and a
// dial "on screen", presses them, and checks what the plugin draws and what
// happens in the Challenge Overlay app. Needs the app running on port 8767
// (use a throwaway data folder, since this changes the run).
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";

const here = dirname(fileURLToPath(import.meta.url));
const pluginFile = join(here, "..", "com.challenge-overlay.controls.sdPlugin", "bin", "plugin.js");
const ID = "com.challenge-overlay.controls";
const APP = "http://127.0.0.1:8767";
const DEVICE = "DEVICE1";

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const getJson = async path => (await fetch(APP + path)).json();

let failures = 0;
function check(label, pass, detail = "") {
  if (!pass) failures += 1;
  console.log(`${pass ? "PASS" : "FAIL"}  ${label}${detail ? `  ->  ${detail}` : ""}`);
}

// ----- fake Stream Deck -----
const server = new WebSocketServer({ port: 0 });
await new Promise(resolve => server.once("listening", resolve));
const port = server.address().port;

const sent = []; // every command the plugin sends
let socket;
const connected = new Promise(resolve => {
  server.on("connection", ws => {
    socket = ws;
    ws.on("message", raw => {
      const message = JSON.parse(raw.toString());
      sent.push(message);
      if (message.event === "registerPlugin") resolve();
    });
  });
});

const info = {
  application: { font: "Arial", language: "en", platform: "windows", platformVersion: "11", version: "7.6.1" },
  colors: { buttonMouseOverBackgroundColor: "#464646", buttonPressedBackgroundColor: "#303030", buttonPressedBorderColor: "#646464", buttonPressedTextColor: "#969696", highlightColor: "#0078FF" },
  devicePixelRatio: 1,
  devices: [
    { id: DEVICE, name: "Stream Deck + XL", size: { columns: 9, rows: 4 }, type: 13 },
    { id: "MINI", name: "Stream Deck Mini", size: { columns: 3, rows: 2 }, type: 1 }
  ],
  plugin: { uuid: ID, version: "1.0.0.0" }
};

// This test rewrites the run, so it only ever runs against a throwaway copy.
const before = await getJson("/status").catch(() => null);
if (!before?.testMode) {
  console.log("Refusing to run: start the app with CHALLENGE_OVERLAY_DATA pointing at a throwaway folder first.");
  process.exit(2);
}
// Start every test from a fresh default setup, saved in full the way the
// control panel saves it, and with no undo steps left over from the setup.
const post = (path, body) => fetch(APP + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
await post("/state", {});
await post("/action", { action: "reset" });
await post("/state", { ...(await getJson("/state")), testRun: Date.now() });

// Stream Deck starts a plugin from inside its .sdPlugin folder.
const plugin = spawn(process.execPath,
  [pluginFile, "-port", String(port), "-pluginUUID", ID, "-registerEvent", "registerPlugin", "-info", JSON.stringify(info)],
  { stdio: ["ignore", "pipe", "pipe"], cwd: join(here, "..", "com.challenge-overlay.controls.sdPlugin") });
// If the plugin never connects, stop instead of waiting forever.
setTimeout(() => {
  if (!socket) {
    console.log("FAIL  plugin did not connect within 10 seconds");
    plugin.kill();
    process.exit(1);
  }
}, 10000);
let pluginErrors = "";
plugin.stderr.on("data", chunk => { pluginErrors += chunk; });

const emit = message => socket.send(JSON.stringify(message));
const keyPayload = (column, row, settings = {}) => ({ controller: "Keypad", coordinates: { column, row }, isInMultiAction: false, resources: {}, settings, state: 0 });
const dialPayload = (extra = {}) => ({ controller: "Encoder", coordinates: { column: 0, row: 0 }, resources: {}, settings: {}, ...extra });

function appear(action, context, payload, device = DEVICE) {
  emit({ action: `${ID}.${action}`, context, device, event: "willAppear", payload });
}
async function press(action, context, payload, holdMs = 60, device = DEVICE) {
  emit({ action: `${ID}.${action}`, context, device, event: "keyDown", payload });
  await sleep(holdMs);
  emit({ action: `${ID}.${action}`, context, device, event: "keyUp", payload });
  await sleep(500);
}

// Text the plugin last drew on a key or strip.
function textOf(image) {
  const svg = decodeURIComponent(String(image).replace(/^data:image\/svg\+xml,/, ""));
  return [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(match => match[1].replace(/&amp;/g, "&")).join(" ");
}
function lastImage(context) {
  const message = sent.filter(m => m.context === context && m.event === "setImage").at(-1);
  return message ? textOf(message.payload.image) : "";
}
function lastStrip(context) {
  const message = sent.filter(m => m.context === context && m.event === "setFeedback").at(-1);
  return message ? textOf(message.payload["full-canvas"]) : "";
}
const count = (context, event) => sent.filter(m => m.context === context && m.event === event).length;

// ----- the test -----
await connected;
check("plugin connects and registers", true);

const start = await getJson("/status");
check("app is running", start.ok === true, `${start.completed}/${start.total}, ${start.ghosts.length} ghosts, current map ${start.currentMap}`);
const ghosts = start.ghosts;

// A page of 30 ghost keys laid out row by row, appearing in a jumbled order.
const slots = [];
for (let row = 0; row < 4; row += 1) for (let column = 0; column < 9; column += 1) slots.push({ row, column });
const ghostSlots = slots.slice(0, 30);
[...ghostSlots].reverse().forEach(slot => appear("ghost", `ghost-${slot.row}-${slot.column}`, keyPayload(slot.column, slot.row)));
appear("status", "status", keyPayload(3, 3));
appear("bloodmoon", "bm", keyPayload(4, 3));
appear("undo", "undo", keyPayload(5, 3));
appear("shuffle", "shuffle", keyPayload(6, 3));
appear("endrun", "endrun", keyPayload(7, 3));
appear("dial", "dial", dialPayload());
appear("more", "more", keyPayload(8, 3));

// A second, tiny deck: a 6-key Stream Deck Mini with four ghost keys.
const miniSlots = [[0, 0], [1, 0], [2, 0], [0, 1]];
const miniKeys = miniSlots.map(([column, row]) => `mini-${row}-${column}`);
miniSlots.forEach(([column, row]) => appear("ghost", `mini-${row}-${column}`, keyPayload(column, row), "MINI"));
appear("more", "mini-more", keyPayload(1, 1), "MINI");
const miniShows = () => miniKeys.map(lastImage);
const pressMore = () => press("more", "mini-more", keyPayload(1, 1), 60, "MINI");
await sleep(1500);

check("small deck: four ghost keys show the first four ghosts", JSON.stringify(miniShows()) === JSON.stringify(ghosts.slice(0, 4)), miniShows().join(", "));
check("small deck: More ghosts key shows page 1 of 8", lastImage("mini-more").includes("1/8"), lastImage("mini-more"));
check("big deck: More ghosts key shows a single page", lastImage("more").includes("1/1"), lastImage("more"));
await pressMore();
check("small deck: More ghosts moves to the next four", JSON.stringify(miniShows()) === JSON.stringify(ghosts.slice(4, 8)) && lastImage("mini-more").includes("2/8"), `${miniShows().join(", ")} (${lastImage("mini-more")})`);
check("small deck: paging does not disturb the big deck", lastImage("ghost-0-0") === ghosts[0] && lastImage("ghost-3-2") === ghosts[29]);
for (let i = 0; i < 6; i += 1) await pressMore();
check("small deck: last page shows the final ghosts and blank spare keys", JSON.stringify(miniShows()) === JSON.stringify([ghosts[28], ghosts[29], "", ""]) && lastImage("mini-more").includes("8/8"), `${miniShows().map(name => name || "(blank)").join(", ")} (${lastImage("mini-more")})`);
await pressMore();
check("small deck: paging wraps back to the first page", JSON.stringify(miniShows()) === JSON.stringify(ghosts.slice(0, 4)) && lastImage("mini-more").includes("1/8"), miniShows().join(", "));

const drawn = ghostSlots.map(slot => lastImage(`ghost-${slot.row}-${slot.column}`));
check("30 ghost keys fill in from the app's list in reading order", JSON.stringify(drawn) === JSON.stringify(ghosts), `${drawn.slice(0, 4).join(", ")} ... ${drawn.at(-1)}`);
check("status key shows map, progress and best", lastImage("status").includes(start.currentMap) && lastImage("status").includes(`${start.completed}/${start.total}`), lastImage("status"));
check("dial strip shows current map and first ghost", lastStrip("dial").includes(start.currentMap) && lastStrip("dial").includes(ghosts[0]), lastStrip("dial"));

// Press the key showing the 5th ghost.
const fifth = ghostSlots[4];
await press("ghost", `ghost-${fifth.row}-${fifth.column}`, keyPayload(fifth.column, fifth.row));
let state = await getJson("/state");
let status = await getJson("/status");
check("ghost key sets that ghost on the current map", state.maps[0].ghost === ghosts[4] && state.maps[0].status === "completed", `${state.maps[0].name}: ${state.maps[0].ghost}`);
check("run moves on to the next map", status.completed === start.completed + 1 && status.currentMap === state.maps[1].name, `now on ${status.currentMap}`);
check("key shows a tick", count(`ghost-${fifth.row}-${fifth.column}`, "showOk") === 1);
check("status key follows", lastImage("status").includes(status.currentMap) && lastImage("status").includes(`${status.completed}/${status.total}`), lastImage("status"));

// Blood Moon on, then off.
await press("bloodmoon", "bm", keyPayload(4, 3));
check("Blood Moon turns on for the current map", (await getJson("/status")).bloodMoon === true && lastImage("bm").includes("ON"), lastImage("bm"));
await press("bloodmoon", "bm", keyPayload(4, 3));
check("Blood Moon turns off again", (await getJson("/status")).bloodMoon === false && lastImage("bm").includes("off"), lastImage("bm"));

// Dial: three clicks clockwise, then press.
emit({ action: `${ID}.dial`, context: "dial", device: DEVICE, event: "dialRotate", payload: dialPayload({ pressed: false, ticks: 3 }) });
await sleep(300);
check("turning the dial scrolls the ghost list", lastStrip("dial").includes(ghosts[3]), lastStrip("dial"));
emit({ action: `${ID}.dial`, context: "dial", device: DEVICE, event: "dialDown", payload: dialPayload() });
await sleep(600);
state = await getJson("/state");
check("pressing the dial sets the shown ghost", state.maps[1].ghost === ghosts[3] && state.maps[1].status === "completed", `${state.maps[1].name}: ${state.maps[1].ghost}`);
emit({ action: `${ID}.dial`, context: "dial", device: DEVICE, event: "dialRotate", payload: dialPayload({ pressed: false, ticks: -4 }) });
await sleep(300);
check("turning back past the start wraps to the end of the list", lastStrip("dial").includes(ghosts.at(-1)), lastStrip("dial"));

// Four presses so far: ghost, Blood Moon on, Blood Moon off, dial. Undo each.
await press("undo", "undo", keyPayload(5, 3));
check("undo reverses the dial press", (await getJson("/status")).completed === start.completed + 1);
await press("undo", "undo", keyPayload(5, 3));
check("undo reverses the Blood Moon press", (await getJson("/status")).bloodMoon === true);
await press("undo", "undo", keyPayload(5, 3));
await press("undo", "undo", keyPayload(5, 3));
status = await getJson("/status");
check("undoing everything returns to the start", status.completed === start.completed && status.currentMap === start.currentMap && status.bloodMoon === false, `${status.completed}/${status.total} on ${status.currentMap}`);
check("four undos each showed a tick", count("undo", "showOk") === 4);
await press("undo", "undo", keyPayload(5, 3));
check("undo with nothing left shows a warning", count("undo", "showAlert") === 1);

// Pin a ghost to one key: the automatic keys must skip it.
const pinnedContext = `ghost-${ghostSlots[0].row}-${ghostSlots[0].column}`;
emit({ action: `${ID}.ghost`, context: pinnedContext, device: DEVICE, event: "didReceiveSettings", payload: keyPayload(0, 0, { ghost: ghosts[10] }) });
await sleep(400);
const afterPin = ghostSlots.map(slot => lastImage(`ghost-${slot.row}-${slot.column}`));
const expectedPool = ghosts.filter(name => name !== ghosts[10]);
check("a pinned key shows its ghost", afterPin[0] === ghosts[10], afterPin[0]);
check("automatic keys skip the pinned ghost", JSON.stringify(afterPin.slice(1)) === JSON.stringify(expectedPool.slice(0, 29)), `${afterPin.slice(1, 4).join(", ")} ...`);
emit({ action: `${ID}.ghost`, context: pinnedContext, device: DEVICE, event: "didReceiveSettings", payload: keyPayload(0, 0, { ghost: "auto" }) });
await sleep(300);

// Settings panel asks for the ghost list.
emit({ action: `${ID}.ghost`, context: pinnedContext, device: DEVICE, event: "propertyInspectorDidAppear" });
emit({ action: `${ID}.ghost`, context: pinnedContext, event: "sendToPlugin", payload: { event: "getGhosts" } });
await sleep(400);
const list = sent.filter(m => m.event === "sendToPropertyInspector").at(-1);
check("settings panel receives the ghost list", list?.payload?.event === "getGhosts" && list.payload.items.length === ghosts.length + 1, `${list?.payload?.items?.length} choices, first: ${list?.payload?.items?.[0]?.label}`);

// A ghost renamed in the app shows up on the keys.
const renamed = { ...(await getJson("/state")) };
renamed.ghosts = (renamed.ghosts || ghosts).map(name => (name === ghosts[0] ? "Renamed Ghost" : name));
await fetch(`${APP}/state`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(renamed) });
await sleep(900);
check("a ghost renamed in the app updates on its key", lastImage(pinnedContext) === "Renamed Ghost", lastImage(pinnedContext));

// Randomise.
const orderBefore = (await getJson("/state")).maps.map(map => map.name).join(",");
await press("shuffle", "shuffle", keyPayload(6, 3));
const orderAfter = (await getJson("/state")).maps.map(map => map.name).join(",");
check("randomise changes the map order", orderBefore !== orderAfter && orderBefore.split(",").sort().join() === orderAfter.split(",").sort().join());

// End run: a tap must not end it, a hold must.
await press("ghost", `ghost-${fifth.row}-${fifth.column}`, keyPayload(fifth.column, fifth.row));
const runsBefore = (await getJson("/history")).runs.length;
await press("endrun", "endrun", keyPayload(7, 3), 100);
check("a quick tap on End run does nothing", (await getJson("/history")).runs.length === runsBefore && (await getJson("/status")).completed === 1 && lastImage("endrun").includes("Hold"), lastImage("endrun"));
await press("endrun", "endrun", keyPayload(7, 3), 1000);
const history = await getJson("/history");
status = await getJson("/status");
check("holding End run logs the run and resets", history.runs.length === runsBefore + 1 && history.runs.at(-1).completed === 1 && status.completed === 0, `logged ${history.runs.at(-1)?.completed}/${history.runs.at(-1)?.total}, now ${status.completed}/${status.total}`);

// Small deck: page forward, press a ghost, and the deck returns to page one.
const live = (await getJson("/status")).ghosts;
await pressMore();
await pressMore();
check("small deck: page 3 shows ghosts 9 to 12", JSON.stringify(miniShows()) === JSON.stringify(live.slice(8, 12)), miniShows().join(", "));
await press("ghost", miniKeys[1], keyPayload(1, 0), 60, "MINI");
state = await getJson("/state");
check("small deck: pressing a ghost on page 3 sets it on the current map", state.maps[0].ghost === live[9] && state.maps[0].status === "completed", `${state.maps[0].name}: ${state.maps[0].ghost}`);
check("small deck: returns to the first page for the next map", JSON.stringify(miniShows()) === JSON.stringify(live.slice(0, 4)) && lastImage("mini-more").includes("1/8"), `${miniShows().join(", ")} (${lastImage("mini-more")})`);

check("plugin reported no errors", pluginErrors.trim() === "", pluginErrors.trim().slice(0, 300));

// With --preview, saves a page showing every key and the dial strip as drawn.
if (process.argv.includes("--preview")) {
  const { writeFileSync } = await import("node:fs");
  await press("ghost", `ghost-${fifth.row}-${fifth.column}`, keyPayload(fifth.column, fifth.row));
  await press("bloodmoon", "bm", keyPayload(4, 3));
  const image = (context, event, pick) => sent.filter(m => m.context === context && m.event === event).map(pick).at(-1);
  const cells = slots.map(slot => {
    const context = { "3,3": "status", "4,3": "bm", "5,3": "undo", "6,3": "shuffle", "7,3": "endrun" }[`${slot.column},${slot.row}`] || `ghost-${slot.row}-${slot.column}`;
    const src = image(context, "setImage", m => m.payload.image);
    return src ? `<img src="${src}" width="96" height="96">` : `<div class="empty"></div>`;
  });
  const strip = image("dial", "setFeedback", m => m.payload["full-canvas"]);
  writeFileSync(join(here, "preview.html"),
    `<!doctype html><meta charset="utf-8"><title>Stream Deck preview</title><style>body{background:#000;margin:16px;font-family:Arial;color:#aaa}.grid{display:grid;grid-template-columns:repeat(9,96px);gap:10px}.grid img,.empty{border-radius:12px;width:96px;height:96px}.empty{background:#0c0c0c}.strip{margin-top:14px}</style><div class="grid">${cells.join("")}</div><div class="strip"><img src="${strip}" width="200" height="100"></div>`);
  console.log("preview written");
}

plugin.kill();
server.close();
console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll checks passed");
process.exit(failures ? 1 : 0);

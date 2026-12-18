// Shared by the control panel, the overlay and the app itself: the styling
// options and their defaults, the fonts the overlay loads, and the rules for
// how a challenge run moves forward.
(function (root) {
  // Defaults reproduce the original look exactly.
  const styleDefaults = {
    // Layout. The canvas is the size of the OBS Browser Source.
    canvasWidth: 800,
    canvasHeight: 1600,
    align: "left",
    scale: 100,
    padding: 24,
    columns: 1,
    columnGap: 40,

    // Title
    showTitle: true,
    titleFont: "",
    titleSize: 64,
    titleGap: 24,
    titleUppercase: true,

    // Best and Current
    showBest: true,
    bestLabel: "BEST:",
    showCurrent: true,
    currentLabel: "CURRENT:",
    // Typed after the Current number, e.g. "out of 17" or "/{total}".
    currentSuffix: "",
    scoreFont: "",
    scoreSize: 38,
    scoreSpacing: 7,
    scoreGap: 30,
    scoreUppercase: true,

    // Map list
    mapFont: "",
    mapSize: 31,
    rowHeight: 38,
    mapUppercase: true,
    showGhosts: true,
    separator: "–",
    bloodMoonMarker: "(BM)",
    bloodMoonColor: "#ff2a2a",

    // Text effects
    bold: false,
    italic: false,
    letterSpacing: 0,
    outlineWidth: 0,
    outlineColor: "#000000",
    shadow: false,
    shadowColor: "#000000",
    shadowBlur: 6,
    shadowX: 2,
    shadowY: 2,

    // Background panel
    panel: false,
    panelColor: "#000000",
    panelOpacity: 60,
    panelRadius: 16,
    panelPadding: 20,

    // Extra fonts installed on this PC, comma separated
    extraFonts: ""
  };

  // Fonts loaded by the overlay from Google Fonts.
  const fonts = [
    "Concert One", "Anton", "Bangers", "Bebas Neue", "Black Ops One", "Butcherman",
    "Creepster", "Fredoka", "Inter", "Luckiest Guy", "Montserrat", "Nosifer",
    "Orbitron", "Oswald", "Permanent Marker", "Poppins", "Press Start 2P",
    "Righteous", "Roboto Condensed", "Rubik", "Russo One", "Special Elite",
    "Staatliches", "Teko"
  ];

  const defaultColors = {
    title: "#ffffff",
    best: "#fff000",
    current: "#00d7ff",
    map: "#8d8d8d",
    currentMap: "#00ed00",
    complete: "#ffffff"
  };

  const defaultMapNames = [
    "POINT HOPE", "POINT HOPE (R)", "WOODWIND", "TANGLEWOOD", "EDGEFIELD", "RIDGEVIEW",
    "NELL'S", "WILLOW", "GRAFTON", "BLEASDALE", "PRISON (R)", "SUNNY (R)",
    "BROWNSTONE (R)", "MAPLE", "PRISON", "SUNNY", "BROWNSTONE"
  ];

  const defaultGhosts = [
    "Aswang", "Banshee", "Dayan", "Deildegast", "Demon", "Deogen", "Gallu", "Goryo",
    "Hantu", "Jinn", "Kormos", "Mare", "Moroi", "Myling", "Obake", "Obambo", "Oni",
    "Onryo", "Phantom", "Poltergeist", "Raiju", "Revenant", "Shade", "Spirit", "Thaye",
    "The Mimic", "The Twins", "Wraith", "Yokai", "Yurei"
  ];

  function cleanFontName(name) {
    return String(name || "").replace(/["';{}<>\\]/g, "").trim();
  }

  function parseExtraFonts(text) {
    return String(text || "")
      .split(",")
      .map(cleanFontName)
      .filter(Boolean)
      .slice(0, 20);
  }

  function normalizeStyle(value) {
    const out = { ...styleDefaults };
    if (!value || typeof value !== "object") return out;
    Object.keys(styleDefaults).forEach(key => {
      if (!(key in value)) return;
      const fallback = styleDefaults[key];
      if (typeof fallback === "number") {
        const number = Number(value[key]);
        if (Number.isFinite(number)) out[key] = number;
      } else if (typeof fallback === "boolean") {
        out[key] = Boolean(value[key]);
      } else {
        out[key] = String(value[key] ?? "");
      }
    });
    if (!["left", "center", "right"].includes(out.align)) out.align = "left";
    out.columns = Math.min(4, Math.max(1, Math.round(out.columns)));
    out.canvasWidth = Math.min(7680, Math.max(100, Math.round(out.canvasWidth)));
    out.canvasHeight = Math.min(7680, Math.max(100, Math.round(out.canvasHeight)));
    return out;
  }

  // The Current number plus the text typed after it. {total} becomes the
  // number of maps. A space goes between them unless the text starts with
  // punctuation such as "/", so both "0 out of 17" and "0/17" work.
  function currentText(current, suffix, total) {
    const extra = String(suffix || "").replace(/\{total\}/gi, String(total)).trimEnd();
    if (!extra.trim()) return String(current);
    const joined = /^[\s/\\|:,.)\]-]/.test(extra) ? extra : " " + extra;
    return String(current) + joined;
  }

  // ---------- the challenge itself ----------

  const tidyName = name => String(name ?? "").trim().replace(/\s+/g, " ");

  function defaultMaps() {
    return defaultMapNames.map((name, index) => ({
      name,
      ghost: "",
      status: index === 0 ? "current" : "default",
      color: "",
      bloodMoon: false
    }));
  }

  // Fills in anything missing so the rest of the code can rely on every field.
  // An empty object becomes a fresh default setup.
  function normalizeState(value) {
    const safe = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    safe.colors = { ...defaultColors, ...(safe.colors && typeof safe.colors === "object" ? safe.colors : {}) };
    safe.style = normalizeStyle(safe.style);
    // No list saved yet: start from the defaults. An emptied list stays empty.
    safe.ghosts = Array.isArray(safe.ghosts) ? safe.ghosts.map(tidyName).filter(Boolean) : [...defaultGhosts];
    safe.maps = (Array.isArray(safe.maps) && safe.maps.length ? safe.maps : defaultMaps()).map(map => ({
      name: String((map && map.name) || ""),
      ghost: String((map && map.ghost) || ""),
      status: ["default", "current", "completed"].includes(map && map.status) ? map.status : "default",
      color: String((map && map.color) || ""),
      bloodMoon: Boolean(map && map.bloodMoon)
    }));
    safe.title = String(safe.title ?? "!MEGAPOC");
    safe.best = String(safe.best ?? `0/${safe.maps.length}`);
    safe.font = String(safe.font ?? "Concert One");
    safe.autoBest = Boolean(safe.autoBest);
    safe.current = String(completedCount(safe));
    return safe;
  }

  function completedCount(state) {
    return state.maps.filter(map => map.status === "completed").length;
  }

  // When "update Best automatically" is on, raises Best as soon as the number
  // of completed maps passes it. Returns true if Best changed.
  function applyAutoBest(state) {
    if (!state.autoBest) return false;
    const completed = completedCount(state);
    const match = /^\s*(\d+)/.exec(String(state.best));
    const best = match ? Number(match[1]) : 0;
    if (completed <= best) return false;
    state.best = `${completed}/${state.maps.length}`;
    return true;
  }

  // Moves the "current" marker to the next unfinished map. It follows the
  // visible map order: the map after the one just completed, or after the last
  // completed map that has a ghost entered.
  function setNextMapCurrent(state, completedIndex = null) {
    state.maps.forEach(map => {
      if (map.status === "current") map.status = "default";
    });

    let anchorIndex = Number.isInteger(completedIndex) ? completedIndex : -1;
    if (anchorIndex < 0) {
      state.maps.forEach((map, index) => {
        if (map.status === "completed" && map.ghost.trim() !== "") anchorIndex = index;
      });
    }

    let nextIndex = state.maps.findIndex((map, index) => index > anchorIndex && map.status !== "completed");
    // With no completed ghost yet, the first unfinished map is Current.
    if (nextIndex === -1 && anchorIndex < 0) {
      nextIndex = state.maps.findIndex(map => map.status !== "completed");
    }
    if (nextIndex !== -1) state.maps[nextIndex].status = "current";
  }

  // The map being played: the one marked current, else the first unfinished one.
  function currentMapIndex(state) {
    const marked = state.maps.findIndex(map => map.status === "current");
    return marked !== -1 ? marked : state.maps.findIndex(map => map.status !== "completed");
  }

  // Keeps Current and Best in step after any change to the maps.
  function settle(state) {
    state.current = String(completedCount(state));
    applyAutoBest(state);
  }

  function resetRun(state) {
    state.maps.forEach((map, index) => {
      map.ghost = "";
      map.status = index === 0 ? "current" : "default";
      map.bloodMoon = false;
    });
    settle(state);
  }

  // Shuffles the maps that are not completed yet. Completed maps stay put.
  function shuffleOpenMaps(state, random = Math.random) {
    const openSlots = state.maps
      .map((map, index) => (map.status === "completed" ? -1 : index))
      .filter(index => index >= 0);
    if (openSlots.length < 2) return false;

    const picked = openSlots.map(index => state.maps[index]);
    for (let i = picked.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [picked[i], picked[j]] = [picked[j], picked[i]];
    }
    openSlots.forEach((slot, n) => {
      state.maps[slot] = picked[n];
    });
    setNextMapCurrent(state);
    return true;
  }

  // One-press commands, used by the Stream Deck plugin. Changes `state` in
  // place and reports what happened in words a key can show.
  function applyAction(state, request) {
    const done = message => ({ ok: true, message });
    const refuse = message => ({ ok: false, message });
    const index = currentMapIndex(state);
    const map = index === -1 ? null : state.maps[index];

    switch (request.action) {
      case "ghost": {
        const name = tidyName(request.name);
        if (!name) return refuse("No ghost was given");
        if (!map) return refuse("Every map is already completed");
        map.ghost = name;
        map.status = "completed";
        setNextMapCurrent(state, index);
        settle(state);
        return done(`${map.name}: ${name}`);
      }
      case "complete": {
        if (!map) return refuse("Every map is already completed");
        map.status = "completed";
        setNextMapCurrent(state, index);
        settle(state);
        return done(`${map.name} completed`);
      }
      case "bloodMoon": {
        if (!map) return refuse("Every map is already completed");
        map.bloodMoon = !map.bloodMoon;
        return done(map.bloodMoon ? `Blood Moon on ${map.name}` : `Blood Moon off for ${map.name}`);
      }
      case "shuffle":
        return shuffleOpenMaps(state) ? done("Remaining maps randomised") : refuse("Not enough unfinished maps to shuffle");
      case "reset":
        resetRun(state);
        return done("Progress reset");
      default:
        return refuse("Unknown action");
    }
  }

  // What a Stream Deck key needs to know to draw itself.
  function statusOf(state) {
    const index = currentMapIndex(state);
    const map = index === -1 ? null : state.maps[index];
    return {
      title: state.title,
      best: state.best,
      completed: completedCount(state),
      total: state.maps.length,
      finished: index === -1,
      currentMap: map ? map.name : "",
      bloodMoon: Boolean(map && map.bloodMoon),
      ghosts: state.ghosts.filter(Boolean)
    };
  }

  const api = {
    styleDefaults, fonts, defaultGhosts, cleanFontName, parseExtraFonts, normalizeStyle, currentText,
    normalizeState, completedCount, applyAutoBest, setNextMapCurrent, currentMapIndex,
    resetRun, shuffleOpenMaps, applyAction, statusOf
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OverlayShared = api;
})(typeof window !== "undefined" ? window : globalThis);

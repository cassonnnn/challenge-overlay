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

  // Fonts bundled with the app. After adding one here, run fetch-fonts.mjs.
  const fonts = [
    "Concert One", "Abril Fatface", "Alfa Slab One", "Anton", "Architects Daughter",
    "Archivo Black", "Audiowide", "Bangers", "Barlow Condensed", "Bebas Neue", "Black Ops One",
    "Bungee", "Butcherman", "Caveat", "Chakra Petch", "Changa One", "Cinzel", "Comfortaa",
    "Comic Neue", "Creepster", "Eater", "Exo 2", "Fjalla One", "Fredoka", "Frijole", "Fugaz One",
    "Gloria Hallelujah", "Griffy", "Henny Penny", "Inter", "Jolly Lodger", "Kanit", "Lacquer",
    "Lexend", "Lilita One", "Lobster", "Luckiest Guy", "MedievalSharp", "Metal Mania", "Montserrat",
    "Mystery Quest", "New Rocker", "Nosifer", "Nunito", "Orbitron", "Oswald", "Pacifico",
    "Passion One", "Patrick Hand", "Permanent Marker", "Pirata One", "Playfair Display", "Poppins",
    "Press Start 2P", "Rajdhani", "Righteous", "Roboto Condensed", "Rock Salt", "Rubik",
    "Rubik Distressed", "Rubik Glitch", "Rubik Mono One", "Rubik Wet Paint", "Russo One", "Rye",
    "Satisfy", "Shadows Into Light", "Share Tech Mono", "Sigmar One", "Silkscreen", "Special Elite",
    "Staatliches", "Teko", "Titan One", "Ultra", "Uncial Antiqua", "VT323"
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
      bloodMoon: false,
      extraRuns: []
    }));
  }

  // ---------- back-to-back runs ----------
  // With "Back to back" on, the run carries on after every map is completed.
  // The first run of a map is its own ghost, status and bloodMoon. Any later
  // runs are listed in map.extraRuns, as many as are played. Only the last one
  // in the list can be unfinished.

  function normalizeExtraRuns(value) {
    const out = [];
    for (const run of Array.isArray(value) ? value : []) {
      if (!run || typeof run !== "object") continue;
      out.push({ ghost: String(run.ghost || ""), done: Boolean(run.done), bloodMoon: Boolean(run.bloodMoon) });
      if (!run.done) break;
    }
    return out;
  }

  // The next extra run of a map, added to its list if it is not there yet.
  function nextExtraRun(map) {
    if (!Array.isArray(map.extraRuns)) map.extraRuns = [];
    const last = map.extraRuns[map.extraRuns.length - 1];
    if (last && !last.done) return last;
    const run = { ghost: "", done: false, bloodMoon: false };
    map.extraRuns.push(run);
    return run;
  }

  // The finished runs of one map, in the order they were played.
  function finishedRuns(state, map) {
    if (map.status !== "completed") return [];
    const first = { ghost: map.ghost, bloodMoon: map.bloodMoon };
    if (!state.backToBack) return [first];
    return [first, ...normalizeExtraRuns(map.extraRuns).filter(run => run.done)];
  }

  // The number typed for "Going for", or 0 for none.
  const normalizeGoal = value => Math.min(9999, Math.max(0, Math.round(Number(value) || 0)));

  // What Best is out of: the number of maps, or the goal of a back-to-back
  // run, e.g. 34 for doing 17 maps twice.
  function runTotal(state) {
    return (state.backToBack && normalizeGoal(state.backToBackGoal)) || state.maps.length;
  }

  // Shows Best out of the current total, keeping the record itself. Text that
  // is not in the "17/17" form is left as typed.
  function retotalBest(state) {
    state.best = String(state.best).replace(/^(\s*\d+\s*\/\s*)\d+(\s*)$/, `$1${runTotal(state)}$2`);
  }

  const leadingNumber = text => Number((/^\s*(\d+)/.exec(String(text)) || [])[1] || 0);

  // Ticks or unticks "Back to back". Normal and back-to-back runs each have
  // their own Best; the one not in use waits in parkedBest.
  function setBackToBack(state, on) {
    if (Boolean(state.backToBack) === on) return;
    const parked = state.parkedBest;
    state.parkedBest = state.best;
    state.backToBack = on;
    if (parked && !(on && leadingNumber(state.best) > leadingNumber(parked))) {
      state.best = parked;
    } else if (on) {
      // First time, or a normal run has since beaten it: carry the record over.
      if (normalizeGoal(state.backToBackGoal)) retotalBest(state);
    } else if (/^\s*\d+\s*\/\s*\d+\s*$/.test(state.best)) {
      state.best = `${Math.min(leadingNumber(state.best), state.maps.length)}/${state.maps.length}`;
    }
    settle(state);
  }

  // Every map done at least once.
  const everyMapDone = state => state.maps.length > 0 && state.maps.every(map => map.status === "completed");

  // The repeat being played once every map has been done: which map, and which
  // round (2 or more). Null while first runs remain, or with "Back to back" off.
  function currentRepeat(state) {
    if (!state.backToBack || !everyMapDone(state)) return null;
    const counts = state.maps.map(map => finishedRuns(state, map).length);
    const round = Math.min(...counts) + 1;
    // Like the first round: the map after the last one done, else the first open one.
    const last = counts.findLastIndex(count => count >= round);
    const next = counts.findIndex((count, index) => index > last && count < round);
    return { index: next !== -1 ? next : counts.findIndex(count => count < round), round };
  }

  // True once at least one map has been repeated in the current round.
  function repeatStarted(state) {
    const repeat = currentRepeat(state);
    return Boolean(repeat) && state.maps.some(map => finishedRuns(state, map).length >= repeat.round);
  }

  // All finished runs as a flat list, for the run history.
  function finishedRunList(state) {
    const perMap = state.maps.map(map => finishedRuns(state, map)
      .map((run, round) => ({ round, name: map.name, ghost: run.ghost, bloodMoon: run.bloodMoon })));
    return perMap.flat()
      .sort((a, b) => a.round - b.round)
      .map(({ round, ...run }) => run);
  }

  // Empties every map for a new run. The first map becomes Current.
  function clearProgress(maps) {
    maps.forEach((map, index) => {
      map.ghost = "";
      map.status = index === 0 ? "current" : "default";
      map.bloodMoon = false;
      map.extraRuns = [];
    });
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
      bloodMoon: Boolean(map && map.bloodMoon),
      extraRuns: normalizeExtraRuns(map && map.extraRuns)
    }));
    safe.title = String(safe.title ?? "!MEGAPOC");
    safe.best = String(safe.best ?? `0/${safe.maps.length}`);
    safe.font = String(safe.font ?? "Concert One");
    safe.autoBest = Boolean(safe.autoBest);
    safe.backToBack = Boolean(safe.backToBack);
    safe.backToBackGoal = normalizeGoal(safe.backToBackGoal);
    safe.parkedBest = String(safe.parkedBest ?? "");
    safe.current = String(completedCount(safe));
    return safe;
  }

  // The Current number. Back-to-back runs carry it on past the number of maps.
  function completedCount(state) {
    return state.maps.reduce((sum, map) => sum + finishedRuns(state, map).length, 0);
  }

  // When "update Best automatically" is on, raises Best as soon as the number
  // of completed maps passes it. Returns true if Best changed.
  function applyAutoBest(state) {
    if (!state.autoBest) return false;
    // The first round of a back-to-back run also counts for the normal Best.
    if (state.backToBack && state.parkedBest) {
      const firstRound = state.maps.filter(map => map.status === "completed").length;
      if (firstRound > leadingNumber(state.parkedBest)) state.parkedBest = `${firstRound}/${state.maps.length}`;
    }
    const completed = completedCount(state);
    if (completed <= leadingNumber(state.best)) return false;
    state.best = `${completed}/${runTotal(state)}`;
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

  // The map being played: the one marked current, else the first unfinished
  // one, else the next back-to-back repeat.
  function currentMapIndex(state) {
    const marked = state.maps.findIndex(map => map.status === "current");
    if (marked !== -1) return marked;
    const unfinished = state.maps.findIndex(map => map.status !== "completed");
    if (unfinished !== -1) return unfinished;
    const repeat = currentRepeat(state);
    return repeat ? repeat.index : -1;
  }

  // Keeps Current and Best in step after any change to the maps.
  function settle(state) {
    state.current = String(completedCount(state));
    applyAutoBest(state);
  }

  function resetRun(state) {
    clearProgress(state.maps);
    settle(state);
  }

  // Shuffles the maps that are not completed yet. Completed maps stay put.
  // In a back-to-back round, that means the maps not yet repeated.
  function shuffleOpenMaps(state, random = Math.random) {
    const repeat = currentRepeat(state);
    const isDone = map => (repeat ? finishedRuns(state, map).length >= repeat.round : map.status === "completed");
    const openSlots = state.maps
      .map((map, index) => (isDone(map) ? -1 : index))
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
    const repeat = currentRepeat(state);
    // Where the run being played is stored: the map itself, or an extra run.
    const run = repeat ? nextExtraRun(map) : map;
    const finish = () => {
      if (repeat) run.done = true;
      else map.status = "completed";
      setNextMapCurrent(state, index);
      settle(state);
    };

    switch (request.action) {
      case "ghost": {
        const name = tidyName(request.name);
        if (!name) return refuse("No ghost was given");
        if (!map) return refuse("Every map is already completed");
        run.ghost = name;
        finish();
        return done(`${map.name}: ${name}`);
      }
      case "complete": {
        if (!map) return refuse("Every map is already completed");
        finish();
        return done(`${map.name} completed`);
      }
      case "bloodMoon": {
        if (!map) return refuse("Every map is already completed");
        run.bloodMoon = !run.bloodMoon;
        return done(run.bloodMoon ? `Blood Moon on ${map.name}` : `Blood Moon off for ${map.name}`);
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
    const repeat = currentRepeat(state);
    const run = repeat ? normalizeExtraRuns(map.extraRuns).find(extra => !extra.done) : map;
    return {
      title: state.title,
      best: state.best,
      completed: completedCount(state),
      total: runTotal(state),
      finished: index === -1,
      currentMap: map ? map.name : "",
      bloodMoon: Boolean(run && run.bloodMoon),
      ghosts: state.ghosts.filter(Boolean)
    };
  }

  const api = {
    styleDefaults, fonts, defaultGhosts, cleanFontName, parseExtraFonts, normalizeStyle, currentText,
    normalizeExtraRuns, nextExtraRun, finishedRuns, normalizeGoal, runTotal, retotalBest, setBackToBack, repeatStarted,
    everyMapDone, currentRepeat, finishedRunList, clearProgress,
    normalizeState, completedCount, applyAutoBest, setNextMapCurrent, currentMapIndex,
    resetRun, shuffleOpenMaps, applyAction, statusOf
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OverlayShared = api;
})(typeof window !== "undefined" ? window : globalThis);

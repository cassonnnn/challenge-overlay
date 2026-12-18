// One-off build step: downloads the overlay's fonts from Google Fonts into
// web/fonts so the app can serve them itself. After this the overlay never
// contacts Google, and works with no internet connection.
//
// Also downloads each font's licence, which must travel with the font files.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { fonts } = require("./web/shared.js");

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "web", "fonts");
const licenceDir = join(outDir, "licences");
rmSync(outDir, { recursive: true, force: true });
mkdirSync(licenceDir, { recursive: true });

// Families that come in regular and bold; the rest only have one weight.
const twoWeights = new Set(["Fredoka", "Inter", "Montserrat", "Orbitron", "Oswald", "Poppins", "Roboto Condensed", "Rubik", "Teko"]);
// Western European text only; other alphabets would triple the download.
const subsets = new Set(["latin", "latin-ext"]);
// A current browser name, so Google answers with compact .woff2 files.
const browser = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

const query = fonts
  .map(name => `family=${name.replace(/ /g, "+")}${twoWeights.has(name) ? ":wght@400;700" : ""}`)
  .join("&");
const css = await (await fetch(`https://fonts.googleapis.com/css2?${query}&display=swap`, { headers: { "User-Agent": browser } })).text();

const saved = new Map(); // remote address -> local file name
let localCss = "/* Fonts bundled with Challenge Overlay. Licences are in the licences folder. */\n";
const found = new Set();

for (const [, subset, block] of css.matchAll(/\/\* ([\w-]+) \*\/\s*@font-face\s*\{([^}]*)\}/g)) {
  if (!subsets.has(subset)) continue;
  const family = /font-family:\s*'([^']+)'/.exec(block)?.[1];
  const address = /url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.woff2)\)/.exec(block)?.[1];
  if (!family || !address) continue;
  found.add(family);

  if (!saved.has(address)) {
    const file = `${family.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${address.split("/").pop()}`;
    writeFileSync(join(outDir, file), Buffer.from(await (await fetch(address)).arrayBuffer()));
    saved.set(address, file);
  }
  localCss += `/* ${subset} */\n@font-face {${block.replace(address, `/fonts/${saved.get(address)}`)}}\n`;
}
writeFileSync(join(outDir, "fonts.css"), localCss, "utf8");

// Licences, from Google's public font repository.
const licences = [];
for (const family of fonts) {
  const folder = family.toLowerCase().replace(/[^a-z0-9]/g, "");
  let text = "";
  let kind = "";
  for (const [group, file, label] of [["ofl", "OFL.txt", "SIL Open Font License 1.1"], ["apache", "LICENSE.txt", "Apache License 2.0"], ["ufl", "UFL.txt", "Ubuntu Font Licence 1.0"]]) {
    const response = await fetch(`https://raw.githubusercontent.com/google/fonts/main/${group}/${folder}/${file}`);
    if (response.ok) {
      text = await response.text();
      kind = label;
      break;
    }
  }
  if (text) writeFileSync(join(licenceDir, `${family}.txt`), text, "utf8");
  licences.push({ family, kind });
}

writeFileSync(join(outDir, "LICENCES.txt"),
  "Challenge Overlay includes these fonts. Each is free to use and to share under the licence named.\n" +
  "The full licence text for each font is in the licences folder next to this file.\n\n" +
  licences.map(({ family, kind }) => `${family}: ${kind || "licence not found"}`).join("\n") + "\n", "utf8");

const missingFonts = fonts.filter(name => !found.has(name));
const missingLicences = licences.filter(item => !item.kind).map(item => item.family);
console.log(`font files: ${saved.size}`);
console.log(`families bundled: ${found.size} of ${fonts.length}${missingFonts.length ? ` (missing: ${missingFonts.join(", ")})` : ""}`);
console.log(`licences: ${licences.length - missingLicences.length} of ${licences.length}${missingLicences.length ? ` (missing: ${missingLicences.join(", ")})` : ""}`);
console.log(licences.map(item => `${item.family}=${item.kind.split(" ")[0] || "?"}`).join(", "));

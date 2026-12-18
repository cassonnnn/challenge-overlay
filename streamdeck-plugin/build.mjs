// Bundles src/plugin.js and the Stream Deck SDK into the single file that
// Stream Deck runs: <plugin>.sdPlugin/bin/plugin.js
import { build } from "esbuild";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const bin = join(here, "com.challenge-overlay.controls.sdPlugin", "bin");
mkdirSync(bin, { recursive: true });

await build({
  entryPoints: [join(here, "src", "plugin.js")],
  outfile: join(bin, "plugin.js"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  // Some bundled packages still call require(); give them one.
  banner: { js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);' },
  logLevel: "warning"
});

// Tells Node the bundle is an ES module.
writeFileSync(join(bin, "package.json"), '{ "type": "module" }\n', "utf8");
console.log("plugin built");

// Writes the plugin's static images: the small white icons shown in Stream
// Deck's action list, and the default picture for each key.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "com.challenge-overlay.controls.sdPlugin", "imgs");

function write(path, content) {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content, "utf8");
}

// 20 x 20 outline icons, white on transparent, as Stream Deck's action list expects.
const icon = body =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#FFFFFF" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

const icons = {
  ghost: '<path d="M4 17V9a6 6 0 0 1 12 0v8l-2-1.6-2 1.6-2-1.6-2 1.6-2-1.6z"/><circle cx="8" cy="9" r="0.6" fill="#FFFFFF"/><circle cx="12" cy="9" r="0.6" fill="#FFFFFF"/>',
  status: '<path d="M3 5h1M7 5h10M3 10h1M7 10h10M3 15h1M7 15h10"/>',
  bloodmoon: '<path d="M15.5 12.5A6.5 6.5 0 1 1 7.5 4.5a5.2 5.2 0 0 0 8 8z"/>',
  undo: '<path d="M7 5 3.5 8.5 7 12"/><path d="M3.5 8.5H12a4.5 4.5 0 0 1 0 9H8"/>',
  shuffle: '<path d="M3 6h3l7 8h4M3 14h3l2-2.3M17 6h-4l-1.6 1.8"/><path d="m15 4 2 2-2 2M15 12l2 2-2 2"/>',
  endrun: '<path d="M5 17V3"/><path d="M5 4h10l-2.2 3L15 10H5"/>',
  dial: '<circle cx="10" cy="10" r="6.5"/><path d="M10 10V5.5"/>',
  more: '<path d="M4 6h7M4 10h7M4 14h7"/><path d="m13.5 7 3 3-3 3"/>'
};

// The picture a key shows in the Stream Deck app until the plugin draws on it.
const key = lines =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" fill="#17171c"/>` +
  lines.map((line, i) =>
    `<text x="72" y="${72 + (i - (lines.length - 1) / 2) * 32}" font-family="Arial, Helvetica, sans-serif" font-size="26" font-weight="700" fill="#ffffff" text-anchor="middle" dominant-baseline="central">${line}</text>`).join("") +
  `<rect x="14" y="128" width="116" height="6" rx="3" fill="#00ed00"/></svg>`;

const keys = {
  ghost: ["Ghost"],
  status: ["Status"],
  bloodmoon: ["Blood", "Moon"],
  undo: ["Undo"],
  shuffle: ["Random", "maps"],
  endrun: ["End run"],
  dial: ["Ghost", "dial"],
  more: ["More", "ghosts"]
};

for (const name of Object.keys(icons)) {
  write(`actions/${name}/icon.svg`, icon(icons[name]));
  write(`actions/${name}/key.svg`, key(keys[name]));
}

// Category icon: 28 x 28, white on transparent.
write("plugin/category.svg",
  '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 24V12a8 8 0 0 1 16 0v12l-2.7-2.2L16.7 24 14 21.8 11.3 24 8.7 21.8z"/><circle cx="11" cy="12" r="0.9" fill="#FFFFFF"/><circle cx="17" cy="12" r="0.9" fill="#FFFFFF"/></svg>');

console.log("assets written");

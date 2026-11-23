import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(new URL("../../backend/package.json", import.meta.url));
const sharp = require("sharp");
const staticDir = fileURLToPath(new URL("../src/static/", import.meta.url));

const paths = {
  home: '<path d="M3.5 10.5 12 3l8.5 7.5v9a1 1 0 0 1-1 1H15v-6H9v6H4.5a1 1 0 0 1-1-1z"/>',
  wardrobe: '<rect x="4.5" y="3.5" width="15" height="16" rx="1.5"/><path d="M12 3.5v16m-5 0v1.5m10-1.5V21m-7.5-10v2m5-2v2"/>',
  outfits: '<path d="m8.3 4-4 2.3-2 4.5 4 2.2 1.2-1.7V20h9v-8.7l1.2 1.7 4-2.2-2-4.5L15.7 4a3.7 3.7 0 0 1-7.4 0Z"/>',
  account: '<circle cx="12" cy="7.4" r="3.4"/><path d="M4.5 20v-1.2a7.5 7.5 0 0 1 15 0V20"/>',
  arrow: '<path d="M5 12h13m-5-5 5 5-5 5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  weather: '<path d="M8 5V3M4.5 7 3 5.5M2 11h2m7.8-4.4A4.5 4.5 0 0 0 5 12m2.2 7.5h11a3.3 3.3 0 1 0-.3-6.6 5 5 0 0 0-9.5.8 3 3 0 1 0-1.2 5.8Z"/>',
  refresh: '<path d="M20 6v5h-5m5 0A8 8 0 0 0 6.1 6.1M4 18v-5h5m-5 0a8 8 0 0 0 13.9 4.9"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/>',
  commute: '<path d="M6 19l-2 2m14-2 2 2M5 12h14"/><rect x="5" y="3" width="14" height="16" rx="4"/><path d="M8.5 15.5h.1m6.8 0h.1"/>',
  work: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M3 12a25 25 0 0 0 18 0m-9 0v3"/>',
  social: '<path d="M20.3 6.2a4.6 4.6 0 0 0-6.5 0L12 8l-1.8-1.8a4.6 4.6 0 0 0-6.5 6.5L12 21l8.3-8.3a4.6 4.6 0 0 0 0-6.5Z"/>',
  scenes: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M8 3v4m8-4v4M4 10h16m-12 5h2m4 0h2"/>',
  chevron: '<path d="m6.5 9 5.5 5.5L17.5 9"/>',
  camera: '<path d="M3 8h4l1.5-3h7L17 8h4v11H3z"/><circle cx="12" cy="13" r="3"/>',
};

const brand = "#274b3d";
const cream = "#fbf5e9";

function glyph(path, ink, strokeWidth) {
  return `<g fill="none" stroke="${ink}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${path}</g>`;
}

const tabIcons = ["home", "wardrobe", "outfits", "account"];
const pageIcons = Object.entries(paths).filter(([name]) => name !== "home");

async function writeIcon(file, content) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="81" height="81">${content}</svg>`;
  await sharp(Buffer.from(svg)).png().toFile(`${staticDir}${file}.png`);
}

await Promise.all(["icons", "navigation"].map((dir) => mkdir(`${staticDir}${dir}`, { recursive: true })));
await Promise.all([
  ...pageIcons.map(([name, path]) => writeIcon(`icons/${name}`, `<g transform="translate(2 2)">${glyph(path, brand, 1.65)}</g>`)),
  writeIcon("icons/plus-light", `<g transform="translate(2 2)">${glyph(paths.plus, cream, 1.65)}</g>`),
  ...tabIcons.flatMap((name) => [
    writeIcon(`navigation/${name}-default`, `<g transform="translate(3.5 3.5) scale(.875)">${glyph(paths[name], "#62695f", 1.75)}</g>`),
    writeIcon(`navigation/${name}-active`, `<rect x=".5" y=".5" width="27" height="27" rx="9" fill="${brand}"/><g transform="translate(3.5 3.5) scale(.875)">${glyph(paths[name], cream, 1.75)}</g>`),
  ]),
]);

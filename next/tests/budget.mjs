import { readFileSync, readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import assert from "node:assert/strict";

// Match the HTML entry's static assets, excluding worker chunks fetched on demand.
const html = readFileSync("dist/index.html", "utf8");
const sizes = new Map();
for (const file of [
  "index.html",
  ...readdirSync("dist/assets").map((s) => "assets/" + s),
]) {
  const path = "dist/" + file;
  const bytes = gzipSync(readFileSync(path)).length;
  sizes.set(file, bytes);
  console.log(file, bytes, "bytes gzip");
}
const initial = [...sizes].filter(
  ([name]) => name === "index.html" || html.includes(name),
);
assert(initial.some(([name]) => name.endsWith(".js")));
const bytes = initial.reduce((sum, [, n]) => sum + n, 0);
console.log("Initial HTML, JS and CSS:", bytes, "bytes gzip");
assert(bytes <= 250000, "Startup budget exceeded");

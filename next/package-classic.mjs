import { cpSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
const root = process.env.CLASSIC_DIST || "../dist";
const html = readFileSync(root + "/index.html", "utf8");
if (!html.includes('id="app"')) throw Error("Missing PDF canvas");
cpSync(root, "dist/classic", { recursive: true });
copyFileSync("transfer.js", "dist/classic/transfer.js");
writeFileSync(
  "dist/classic/index.html",
  html.replace("</body>", '<script src="./transfer.js"></script></body>'),
);
for (const name of ["LICENSE-MIT", "LICENSE-APACHE"])
  copyFileSync("../" + name, "dist/licenses/" + name);

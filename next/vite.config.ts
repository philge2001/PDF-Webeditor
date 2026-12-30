import { defineConfig } from "vite";
import { readFileSync } from "node:fs";

export default defineConfig({
  base: "./",
  worker: { format: "es" },
  plugins: [
    {
      name: "pdfium-notices",
      generateBundle() {
        for (const name of ["LICENSE", "LICENSE.pdfium"]) {
          this.emitFile({
            type: "asset",
            fileName: "licenses/embedpdf/" + name,
            source: readFileSync("node_modules/@embedpdf/pdfium/" + name),
          });
        }
      },
    },
  ],
});

import { spawn } from "node:child_process";
import { preview } from "vite";

const server = await preview({
  preview: { host: "127.0.0.1", port: 4173, strictPort: true },
});
try {
  for (const script of [
    "engine/engine.test.mjs",
    "engine/pages.test.mjs",
    "engine/export.test.mjs",
    "tests/images.mjs",
    "tests/forms.mjs",
    "tests/export.mjs",
    "tests/suite.mjs",
    "tests/ocr.mjs",
    "tests/search.mjs",
    "tests/e2e.mjs",
    "tests/loading.mjs",
  ]) {
    await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [script], {
        stdio: "inherit",
        env: { ...process.env, EDITOR_URL: "http://127.0.0.1:4173/" },
      });
      child.once("error", reject);
      child.once("exit", (code) =>
        code === 0
          ? resolve()
          : reject(new Error(script + " exited with " + code)),
      );
    });
  }
} finally {
  await server.close();
}

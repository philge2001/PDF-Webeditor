import init, { Editor } from "./engine/pkg/engine.js";

self.onmessage = async ({ data: { file, index, tsv, width, height } }) => {
  try {
    await init();
    const editor = new Editor(new Uint8Array(await file.arrayBuffer()));
    editor.ocr(index, tsv, width, height);
    const bytes = editor.save();
    self.postMessage({ value: bytes }, { transfer: [bytes.buffer] });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};

import init, { Editor } from "./engine/pkg/engine.js";
let editor: Editor;
self.onmessage = async ({ data }) => {
  try {
    if (data instanceof File) {
      await init();
      editor = new Editor(new Uint8Array(await data.arrayBuffer()));
      self.postMessage({ fields: editor.fields() });
    } else {
      for (const [id, value] of data) editor.fill(id, value);
      const bytes = editor.save();
      self.postMessage({ bytes }, { transfer: [bytes.buffer] });
    }
  } catch (e) {
    self.postMessage({ error: String(e) });
  }
};

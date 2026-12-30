import init, { Editor } from "./engine/pkg/engine.js";

let editor: Editor;
// The main thread serializes mutations. Never transfer an editor-owned buffer.
self.onmessage = async ({ data: m }) => {
  try {
    if (m.file) {
      await init();
      editor = new Editor(new Uint8Array(await m.file.arrayBuffer()));
    } else if (m.op === "save") {
      const value = editor.save();
      return self.postMessage(
        { id: m.id, value },
        { transfer: [value.buffer] },
      );
    } else if (m.op === "ink") {
      const points = m.points.flatMap(({ x, y }: { x: number; y: number }) => [
        x,
        y,
      ]);
      editor.ink(m.index, new Float32Array(points), m.highlight);
    } else if (m.op === "add") editor.add(m.index, m.x, m.y, m.text);
    else if (m.op === "undo" ? !editor.undo() : !editor.redo())
      throw Error("Verlauf ist nicht verfügbar.");
    self.postMessage({ id: m.id });
  } catch (e) {
    self.postMessage({ id: m.id, error: String(e) });
  }
};

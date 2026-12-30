self.onmessage = async ({ data: { file, action, ranges, before, source } }) => {
  try {
    const { default: init, Editor } = await import("./engine/pkg/engine.js");
    await init();
    const document = new Editor(new Uint8Array(await file.arrayBuffer()));
    try {
      const bytes = document.organize(
        action,
        ranges,
        before,
        source ? new Uint8Array(await source.arrayBuffer()) : undefined,
      );
      self.postMessage({ bytes }, { transfer: [bytes.buffer] });
    } finally {
      document.free();
    }
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : String(e) });
  }
};
export {};

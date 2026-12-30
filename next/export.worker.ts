import init, { convert, add_font } from "./engine/pkg/export.js";

async function fonts(root: string) {
  const names = ["Sans", "Serif", "Mono"].flatMap((family) =>
    ["Regular", "Bold", "Italic", "BoldItalic"].map(
      (style) => "Liberation" + family + "-" + style,
    ),
  );
  await Promise.all(
    names.map(async (name) => {
      const response = await fetch(new URL(name + ".ttf", root));
      if (!response.ok)
        throw Error("Ersatzschriften konnten nicht geladen werden.");
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (new DataView(bytes.buffer).getUint32(0) !== 0x10000)
        throw Error(
          "Ersatzschriften fehlen. Bitte die vollständige Version verwenden.",
        );
      add_font(name, bytes);
    }),
  );
}

self.onmessage = async ({ data: { file, format, dpi, quality, fontRoot } }) => {
  try {
    await init();
    if (format === "pdfa") await fonts(fontRoot);
    const output = convert(
      new Uint8Array(await file.arrayBuffer()),
      format,
      dpi,
      quality,
    );
    const { bytes, report } = output;
    output.free();
    self.postMessage({ bytes, report }, { transfer: [bytes.buffer] });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

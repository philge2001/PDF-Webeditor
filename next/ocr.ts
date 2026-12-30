type Recognition = {
  setParameters(options: Record<string, string>): Promise<void>;
  recognize(
    canvas: HTMLCanvasElement,
    config: object,
    output: { tsv: true },
  ): Promise<{ data: { tsv: string } }>;
  terminate(): Promise<void>;
};
type TesseractApi = {
  createWorker(
    langs: string[],
    mode: number,
    options: object,
  ): Promise<Recognition>;
};

async function load(base: string) {
  const host = window as Window & { Tesseract?: TesseractApi };
  if (!host.Tesseract) {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = base + "tesseract.min.js";
      script.onload = () => resolve();
      script.onerror = () =>
        reject(Error("Texterkennung konnte nicht geladen werden."));
      document.head.append(script);
    });
  }
  if (!host.Tesseract)
    throw Error(
      "Texterkennung fehlt. Bitte die vollständige Version verwenden.",
    );
  return host.Tesseract;
}

// Only one request at a time per temporary worker.
function call<T>(worker: Worker, msg: object): Promise<T> {
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) =>
      data.error ? reject(Error(data.error)) : resolve(data.value);
    worker.onerror = () => reject(Error("Verarbeitung fehlgeschlagen."));
    worker.postMessage(msg);
  });
}

export function setupOcr(
  button: HTMLButtonElement,
  get: () => Promise<File>,
  replace: (file: File) => Promise<void>,
) {
  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-labelledby", "ocr-title");
  dialog.innerHTML = `
    <form style="display:grid;gap:16px">
      <h2 id="ocr-title">Texterkennung</h2>
      <label>Sprache
        <select style="padding:8px;font:inherit;width:100%;margin-top:5px;border-radius:8px">
          <option value="deu+eng">Deutsch und Englisch</option>
          <option value="deu">Deutsch</option>
          <option value="eng">Englisch</option>
        </select>
      </label>
      <small>Fügt der gescannten Seite durchsuchbaren Text hinzu. Der bisherige Bearbeitungsverlauf wird zurückgesetzt. Die Originaldatei bleibt unverändert.</small>
      <div role="status"></div>
      <div class="actions">
        <button type="button">Abbrechen</button>
        <button type="submit" class="primary">Text erkennen</button>
      </div>
    </form>`;
  document.body.append(dialog);
  const title = dialog.querySelector("h2")!;
  const lang = dialog.querySelector("select")!;
  const status = dialog.querySelector<HTMLElement>("[role=status]")!;
  const [cancel, submit] = dialog.querySelectorAll("button");
  let index = 0;
  let active: AbortController | undefined;
  button.addEventListener("click", () => {
    index =
      Number(document.querySelector<HTMLInputElement>("#page")!.value) - 1;
    title.textContent = "Texterkennung · Seite " + (index + 1);
    status.textContent = "";
    dialog.showModal();
  });
  cancel.onclick = () => {
    active?.abort();
    dialog.close();
  };
  dialog.oncancel = (e) => {
    if (cancel.disabled) e.preventDefault();
    else active?.abort();
  };
  dialog.querySelector("form")!.onsubmit = async (e) => {
    e.preventDefault();
    if (active) return;
    active = new AbortController();
    const { signal } = active;
    submit.disabled = lang.disabled = true;
    const base = new URL("./classic/ocr/", document.baseURI).href;
    let worker: Worker | undefined;
    let recognition: Recognition | undefined;
    const cleanup = () => {
      worker?.terminate();
      void recognition?.terminate();
      worker = recognition = undefined;
    };
    signal.onabort = () => {
      cleanup();
      active = undefined;
      submit.disabled = lang.disabled = false;
    };
    try {
      status.textContent = "Seite wird vorbereitet …";
      const file = await get();
      signal.throwIfAborted();
      worker = new Worker(new URL("./render.worker.ts", import.meta.url), {
        type: "module",
      });
      const pages = await call<{ w: number; h: number }[]>(worker, { file });
      const { w, h } = pages[index];
      const { text } = await call<{ text: string }>(worker, {
        index,
        text: true,
      });
      if (text.trim()) throw Error("Diese Seite enthält bereits Text.");
      // Aim for 300 dpi while bounding the temporary image on large pages.
      const scale = Math.min(
        300 / 72,
        Math.sqrt(9e6 / (w * h)),
        5000 / Math.max(w, h),
      );
      const width = Math.max(1, Math.round(w * scale));
      const height = Math.max(1, Math.round(h * scale));
      const { pixels } = await call<{ pixels: Uint8ClampedArray<ArrayBuffer> }>(
        worker,
        { index, w: width, h: height },
      );
      worker.terminate();
      worker = undefined;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas
        .getContext("2d")!
        .putImageData(new ImageData(pixels, width, height), 0, 0);
      status.textContent = "Sprachdaten werden geladen …";
      const api = await load(base);
      signal.throwIfAborted();
      recognition = await api.createWorker(lang.value.split("+"), 1, {
        workerPath: base + "worker.min.js",
        corePath: base + "core",
        langPath: base + "lang",
        logger: (event: { status: string; progress: number }) => {
          if (!signal.aborted && event.status === "recognizing text")
            status.textContent =
              "Text wird erkannt … " + Math.round(event.progress * 100) + "%";
        },
      });
      signal.throwIfAborted();
      await recognition.setParameters({
        tessedit_pageseg_mode: "3",
        user_defined_dpi: String(Math.max(70, Math.round(72 * scale))),
      });
      signal.throwIfAborted();
      const {
        data: { tsv },
      } = await recognition.recognize(canvas, {}, { tsv: true });
      signal.throwIfAborted();
      cleanup();
      status.textContent = "Textebene wird gespeichert …";
      worker = new Worker(new URL("./ocr.worker.ts", import.meta.url), {
        type: "module",
      });
      const bytes = await call<Uint8Array<ArrayBuffer>>(worker, {
        file,
        index,
        tsv,
        width,
        height,
      });
      cancel.disabled = true;
      await replace(new File([bytes], file.name, { type: "application/pdf" }));
      dialog.close();
    } catch (err) {
      if (!signal.aborted)
        status.textContent = err instanceof Error ? err.message : String(err);
    } finally {
      cleanup();
      if (!signal.aborted) {
        active = undefined;
        cancel.disabled = submit.disabled = lang.disabled = false;
      }
    }
  };
}

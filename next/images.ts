import "./pages.css";

function selection(value: string, count: number) {
  const pages = new Set<number>();
  for (const part of value.split(",")) {
    const match = /^\s*(\d+)(?:\s*[-–—]\s*(\d+))?\s*$/.exec(part);
    if (!match)
      throw Error("Seiten als Liste oder Bereich angeben, z. B. 1–3, 5.");
    const first = Number(match[1]),
      last = Number(match[2] ?? match[1]);
    if (first < 1 || last > count || last < first)
      throw Error(`Bitte Seiten zwischen 1 und ${count} wählen.`);
    for (let n = first; n <= last; n++) pages.add(n);
  }
  return [...pages];
}

export function setupImages(
  button: HTMLButtonElement,
  get: () => Promise<File>,
) {
  const dialog = document.createElement("dialog");
  dialog.id = "images-dialog";
  dialog.setAttribute("aria-labelledby", "images-title");
  dialog.innerHTML = `
    <form>
      <h2 id="images-title">Export und Druck</h2>
      <label>Ausgabe
        <select autofocus>
          <option value="image/png">PNG</option>
          <option value="image/jpeg">JPEG</option>
          <option value="print">PDF drucken</option>
        </select>
      </label>
      <label>Seiten<input type="text" required maxlength="200" placeholder="z. B. 1–3, 5"></label>
      <label>Auflösung (DPI)<input type="number" min="36" max="600" value="150" required></label>
      <small></small>
      <div role="status"></div>
      <a target="_blank" rel="noopener" hidden>PDF zum Drucken öffnen</a>
      <div class="actions">
        <button type="button">Schließen</button>
        <button type="submit" class="primary">Exportieren</button>
      </div>
    </form>`;
  document.body.append(dialog);
  const form = dialog.querySelector("form")!;
  const format = dialog.querySelector("select")!;
  const [range, dpi] = dialog.querySelectorAll("input");
  const [close, submit] = dialog.querySelectorAll("button");
  const hint = dialog.querySelector("small")!;
  const fallback = dialog.querySelector("a")!;
  const status = dialog.querySelector<HTMLElement>("[role=status]")!;
  let frame: HTMLIFrameElement | undefined;
  let worker: Worker | undefined;
  let generation = 0;
  function cleanup() {
    generation++;
    worker?.terminate();
    worker = undefined;
    frame?.remove();
    frame = undefined;
    if (!fallback.hidden) URL.revokeObjectURL(fallback.href);
    fallback.removeAttribute("href");
    fallback.hidden = true;
    status.textContent = "";
  }
  function update(busy = false) {
    const print = format.value === "print";
    format.disabled = submit.disabled = busy;
    for (const field of [range, dpi]) {
      field.disabled = busy || print;
      field.parentElement!.hidden = print;
    }
    hint.textContent = print
      ? "Die PDF enthält die aktuellen Änderungen. Seiten im Druckdialog auswählen."
      : "Pro Seite wird ein Bild heruntergeladen. Mehrere Downloads ggf. im Browser erlauben.";
    submit.textContent = print ? "Drucken" : "Exportieren";
    close.textContent = busy ? "Abbrechen" : "Schließen";
  }
  window.addEventListener("keydown", (event) => {
    if (
      (event.ctrlKey || event.metaKey) &&
      event.key.toLowerCase() === "p" &&
      button.offsetWidth &&
      !document.querySelector("dialog[open]")
    ) {
      event.preventDefault();
      if (button.disabled) return;
      button.click();
      format.value = "print";
      update();
    }
  });
  button.addEventListener("click", () => {
    form.reset();
    range.value =
      document.querySelector<HTMLInputElement>("#page")?.value || "1";
    update();
    dialog.showModal();
  });
  format.onchange = () => {
    cleanup();
    update();
  };
  close.onclick = () => dialog.close();
  dialog.onclose = cleanup;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    cleanup();
    const id = generation;
    update(true);
    status.textContent = "PDF wird vorbereitet …";
    try {
      const file = await get();
      if (id !== generation) return;
      if (format.value === "print") {
        // Keep the PDF available if the native PDF viewer blocks scripted print.
        fallback.href = URL.createObjectURL(
          file.slice(0, file.size, "application/pdf"),
        );
        fallback.hidden = false;
        frame = document.createElement("iframe");
        frame.title = "Druckansicht";
        frame.style.cssText =
          "position:fixed;left:-10000px;top:0;width:1px;height:1px;border:0";
        frame.onload = () => {
          if (id !== generation) return;
          try {
            frame?.contentWindow?.print();
          } catch {
            status.textContent = "Bitte die PDF zum Drucken öffnen.";
          }
        };
        frame.src = fallback.href;
        dialog.append(frame);
        status.textContent = "";
        return;
      }
      // A disposable, independent worker keeps the editor available on cancel.
      const instance = new Worker(
        new URL("./render.worker.ts", import.meta.url),
        { type: "module" },
      );
      worker = instance;
      function request<T>(message: object) {
        return new Promise<T>((resolve, reject) => {
          instance.onmessage = ({ data }) =>
            data.error ? reject(Error(data.error)) : resolve(data.value);
          instance.onerror = () => reject(Error("Bildexport fehlgeschlagen."));
          instance.postMessage(message);
        });
      }
      const sizes = await request<{ w: number; h: number }[]>({ file });
      const selected = selection(range.value, sizes.length);
      const scale = dpi.valueAsNumber / 72;
      for (const [i, n] of selected.entries()) {
        if (id !== generation) return;
        status.textContent = `Bild ${i + 1} von ${selected.length} …`;
        const size = sizes[n - 1];
        const w = Math.max(1, Math.round(size.w * scale)),
          h = Math.max(1, Math.round(size.h * scale));
        const image = await request<Blob>({
          image: format.value,
          index: n - 1,
          w,
          h,
        });
        if (id !== generation) return;
        const link = document.createElement("a");
        link.href = URL.createObjectURL(image);
        link.download =
          file.name.replace(/\.pdf$/i, "") +
          "-" +
          n +
          (format.value === "image/png" ? ".png" : ".jpg");
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      }
      dialog.close();
    } catch (e) {
      if (id === generation)
        status.textContent = e instanceof Error ? e.message : String(e);
    } finally {
      if (id === generation) {
        worker?.terminate();
        worker = undefined;
        update();
      }
    }
  };
}

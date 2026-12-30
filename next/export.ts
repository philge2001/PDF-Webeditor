import "./export.css";

export function setupExport(
  button: HTMLButtonElement,
  get: () => Promise<File>,
) {
  const dialog = document.createElement("dialog");
  dialog.id = "exportDialog";
  dialog.setAttribute("aria-labelledby", "exportTitle");
  dialog.innerHTML = `
 <form>
 <h2 id="exportTitle">Kopie exportieren</h2>
 <label>Format
 <select autofocus>
 <option value="compress">PDF komprimieren</option>
 <option value="pdfa">PDF/A-2b</option>
 <option value="docx">Word (.docx)</option>
 </select></label>
 <fieldset>
 <label>Bildauflösung
 <select>
 <option value="300">300 dpi · Druck</option>
 <option value="150" selected>150 dpi · Büro</option>
 <option value="96">96 dpi · Bildschirm</option>
 <option value="72">72 dpi · Klein</option>
 <option value="0">Original beibehalten</option>
 </select></label>
 <label>JPEG-Qualität (%)
 <input type="number" value="75" min="1" max="100" required>
 </label>
 </fieldset>
 <small></small>
 <div role="status"></div>
 <div class="actions">
 <button type="button">Schließen</button>
 <button type="submit" class="primary">Exportieren</button>
 </div>
 </form>`;
  document.body.append(dialog);
  const form = dialog.querySelector("form")!;
  const [format, dpi] = form.querySelectorAll("select");
  const [cancel, submit] = form.querySelectorAll("button");
  const options = form.querySelector("fieldset")!;
  const quality = form.querySelector("input")!;
  const hint = form.querySelector("small")!;
  const status = form.querySelector<HTMLElement>("[role=status]")!;
  let active: Worker | undefined;
  function stop() {
    active?.terminate();
    active = undefined;
    submit.disabled = format.disabled = false;
    cancel.textContent = "Schließen";
    options.disabled = options.hidden === true;
  }
  function update() {
    status.textContent = "";
    options.disabled = options.hidden = format.value !== "compress";
    quality.disabled = dpi.value === "0";
    hint.textContent =
      format.value === "docx"
        ? "Text und Bilder werden in Lesereihenfolge übernommen. Tabellen, Spalten und Positionen können abweichen."
        : (format.value === "pdfa"
            ? "Anhänge und interaktive Inhalte können entfallen. Bitte Konformität separat prüfen. "
            : "Die Dateigröße kann je nach Inhalt zunehmen. ") +
          "Vorhandene Signaturen werden in der Kopie ungültig.";
  }
  form.onchange = update;
  button.addEventListener("click", () => {
    update();
    dialog.showModal();
  });
  cancel.onclick = () => dialog.close();
  dialog.onclose = stop;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (active) return;
    const worker = new Worker(new URL("./export.worker.ts", import.meta.url), {
      type: "module",
    });
    active = worker;
    submit.disabled = format.disabled = options.disabled = true;
    cancel.textContent = "Abbrechen";
    status.textContent = "Kopie wird erstellt …";
    try {
      const file = await get();
      if (active !== worker) return;
      const mode = format.value;
      const name =
        file.name.replace(/\.pdf$/i, "") +
        (mode === "docx"
          ? ".docx"
          : mode === "pdfa"
            ? "-Archiv.pdf"
            : "-Komprimiert.pdf");
      const type =
        mode === "docx"
          ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          : "application/pdf";
      worker.onerror = () => {
        status.textContent = "Export fehlgeschlagen.";
        stop();
      };
      worker.onmessage = ({ data }) => {
        if (active !== worker) return;
        stop();
        if (data.error) {
          status.textContent = data.error;
          return;
        }
        status.textContent = data.report;
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([data.bytes], { type }));
        link.download = name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      };
      worker.postMessage({
        file,
        format: mode,
        dpi: Number(dpi.value),
        quality: Number(quality.value),
        fontRoot: new URL("./classic/fonts/", document.baseURI).href,
      });
    } catch (error) {
      if (active === worker) {
        stop();
        status.textContent =
          error instanceof Error ? error.message : String(error);
      }
    }
  };
}

import "./pages.css";

export function setupPages(
  button: HTMLButtonElement,
  get: () => Promise<File>,
  replace: (file: File) => Promise<void>,
) {
  const dialog = document.createElement("dialog");
  dialog.id = "organize";
  dialog.setAttribute("aria-labelledby", "organize-title");
  dialog.innerHTML = `
    <form>
      <h2 id="organize-title">Seiten organisieren</h2>
      <label>Aktion
        <select autofocus>
          <option value="right">90° nach rechts drehen</option>
          <option value="left">90° nach links drehen</option>
          <option value="move">Verschieben</option>
          <option value="merge">Weitere PDF einfügen</option>
          <option value="extract">Als neue PDF extrahieren</option>
          <option value="delete">Löschen</option>
        </select>
      </label>
      <label>Seiten<input type="text" required maxlength="200" placeholder="z. B. 1–3, 5"></label>
      <label>Weitere PDF<input type="file" accept=".pdf,application/pdf" required></label>
      <label>Vor Seite<input type="number" min="1" placeholder="Leer lassen für das Ende"></label>
      <small></small>
      <div role="status"></div>
      <div class="actions">
        <button type="button">Abbrechen</button>
        <button type="submit" class="primary">Anwenden</button>
      </div>
    </form>`;
  document.body.append(dialog);
  const form = dialog.querySelector("form")!;
  const action = form.querySelector("select")!;
  const [ranges, source, before] = form.querySelectorAll("input");
  const [cancel, submit] = form.querySelectorAll("button");
  const message = form.querySelector<HTMLElement>("[role=status]")!;
  const hint = form.querySelector("small")!;
  const fields = [ranges, source, before, action];
  function update() {
    const mode = action.value;
    ranges.parentElement!.hidden = mode === "merge";
    source.parentElement!.hidden = mode !== "merge";
    before.parentElement!.hidden = !["move", "merge"].includes(mode);
    for (const field of fields) field.disabled = !!field.parentElement!.hidden;
    message.textContent = "";
    submit.textContent =
      mode === "extract"
        ? "Herunterladen"
        : mode === "delete"
          ? "Seiten löschen"
          : "Anwenden";
    hint.textContent =
      mode === "extract"
        ? "Das geöffnete Dokument bleibt unverändert."
        : "Änderungen übernehmen und den bisherigen Bearbeitungsverlauf zurücksetzen. Die Originaldatei bleibt unverändert.";
    if (mode === "delete")
      hint.textContent +=
        " Gelöschte Inhalte können in älteren PDF-Versionen enthalten bleiben.";
  }
  action.onchange = update;
  button.addEventListener("click", () => {
    form.reset();
    ranges.value =
      document.querySelector<HTMLInputElement>("#page")?.value || "1";
    update();
    dialog.showModal();
  });
  cancel.onclick = () => dialog.close();
  dialog.oncancel = (event) => {
    if (submit.disabled) event.preventDefault();
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const mode = action.value;
    const selected = source.disabled ? undefined : source.files?.[0];
    const target = before.disabled ? 0 : Number(before.value);
    const selection = ranges.value.replace(/[–—]/g, "-");
    for (const control of [...fields, cancel, submit]) control.disabled = true;
    message.textContent = "PDF wird verarbeitet …";
    let worker: Worker | undefined;
    try {
      const file = await get();
      worker = new Worker(new URL("./pages.worker.ts", import.meta.url), {
        type: "module",
      });
      const data = await new Promise<Uint8Array<ArrayBuffer>>(
        (resolve, reject) => {
          worker!.onmessage = ({ data }) =>
            data.error ? reject(new Error(data.error)) : resolve(data.bytes);
          worker!.onerror = () =>
            reject(new Error("PDF-Verarbeitung fehlgeschlagen."));
          worker!.postMessage({
            file,
            action: mode,
            ranges: selection,
            before: target,
            source: selected,
          });
        },
      );
      if (mode === "extract") {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(
          new Blob([data], { type: "application/pdf" }),
        );
        link.download = file.name.replace(/\.pdf$/i, "") + "-Auswahl.pdf";
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      } else {
        await replace(new File([data], file.name, { type: "application/pdf" }));
      }
      dialog.close();
    } catch (error) {
      message.textContent =
        error instanceof Error ? error.message : String(error);
    } finally {
      worker?.terminate();
      for (const field of fields) field.disabled = !!field.parentElement!.hidden;
      cancel.disabled = submit.disabled = false;
    }
  };
}

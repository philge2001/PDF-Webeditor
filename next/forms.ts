type Field = [number, string, string, string, [string, string][]];
export function setupForms(
  button: HTMLButtonElement,
  get: () => Promise<File>,
  replace: (file: File) => Promise<void>,
) {
  button.onclick = async () => {
    const dialog = document.createElement("dialog");
    dialog.id = "fill";
    dialog.innerHTML =
      '<form><h2>Formular ausfüllen</h2><section></section><p role="status">Felder werden geladen …</p><div class="actions"><button type="button">Schließen</button><button class="primary" disabled>Übernehmen</button></div></form>';
    document.body.append(dialog);
    const form = dialog.querySelector("form")!;
    const message = dialog.querySelector("p")!;
    const [cancel, save] = form.querySelectorAll("button");
    const worker = new Worker(new URL("./forms.worker.ts", import.meta.url), {
      type: "module",
    });
    dialog.onclose = () => {
      worker.terminate();
      dialog.remove();
    };
    cancel.onclick = () => dialog.close();
    dialog.showModal();
    let source: File;
    const entries: (() => [number, string] | undefined)[] = [];
    function add([id, name, type, value, opts]: Field) {
      const label = document.createElement("label");
      label.textContent = name;
      let field: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      if (type === "radio" || type === "select") {
        const s = document.createElement("select");
        if (!opts.some(([v]) => v === value)) {
          const initial = new Option(value || "Bitte wählen", value);
          initial.disabled = true;
          s.add(initial);
        }
        for (const [v, title] of opts) s.add(new Option(title || v, v));
        field = s;
      } else if (type === "area") field = document.createElement("textarea");
      else {
        const i = document.createElement("input");
        i.type = type;
        i.checked = !!value;
        field = i;
      }
      field.value = value;
      const read = () =>
        field instanceof HTMLInputElement && type === "checkbox"
          ? field.checked
            ? "1"
            : ""
          : field.value;
      const original = read();
      entries.push(() => (read() === original ? undefined : [id, read()]));
      label.append(field);
      dialog.querySelector("section")!.append(label);
    }
    function failure(error: unknown) {
      message.textContent = String(error);
      save.disabled = true;
      cancel.disabled = false;
    }
    worker.onerror = () => failure("Formular konnte nicht geladen werden.");
    worker.onmessage = async ({ data }) => {
      if (data.error) return failure(data.error);
      if (data.fields) {
        data.fields.forEach(add);
        message.textContent = entries.length
          ? "Übernehmen setzt den Bearbeitungsverlauf zurück."
          : "Keine unterstützten Felder gefunden. Weitere Optionen unter „Alle Werkzeuge“.";
        save.disabled = !entries.length;
      } else {
        try {
          await replace(
            new File([data.bytes], source.name, { type: "application/pdf" }),
          );
          dialog.close();
        } catch (e) {
          failure(e);
        }
      }
    };
    dialog.oncancel = (e) => {
      if (cancel.disabled) e.preventDefault();
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      const values = entries.map((read) => read()).filter(Boolean);
      if (!values.length) return dialog.close();
      cancel.disabled = save.disabled = true;
      worker.postMessage(values);
    };
    try {
      source = await get();
      if (dialog.open) worker.postMessage(source);
    } catch (e) {
      failure(e);
    }
  };
}

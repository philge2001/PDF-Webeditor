import { setupForms } from "./forms";
import { setupExport } from "./export";
import { setupImages } from "./images";
import { setupOcr } from "./ocr";
import { setupInk, drawStroke, type Stroke } from "./ink";
import { setupPages } from "./pages";
import { setupSearch } from "./search";
import { openTools } from "./tools";
import "./markers.css";
const el = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const button = (id: string) => el<HTMLButtonElement>(id);
const viewer = el("viewer"),
  picker = el<HTMLInputElement>("file"),
  page = el<HTMLInputElement>("page");
const dialog = el<HTMLDialogElement>("dialog"),
  input = el<HTMLTextAreaElement>("text");
type Size = { w: number; h: number };
type Position = { u: number; v: number };
type Note = Position & { text: string };
type Change = (Note & { index: number }) | Stroke;
type Rendered = { pixels: Uint8ClampedArray<ArrayBuffer>; notes: Note[] };

class Channel {
  seq = 0;
  pending = new Map<
    number,
    { resolve: (value: any) => void; reject: (err: Error) => void }
  >();
  failed = false;
  constructor(private worker: Worker) {
    worker.onmessage = ({ data }) => {
      const task = this.pending.get(data.id);
      this.pending.delete(data.id);
      if (data.error) task?.reject(Error(data.error));
      else task?.resolve(data.value);
    };
    worker.onerror = () => this.close();
  }
  call<T = void>(msg: object): Promise<T> {
    return new Promise((resolve, reject) => {
      if (this.failed) return reject(Error("Worker nicht verfügbar."));
      const id = ++this.seq;
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ ...msg, id });
    });
  }
  close() {
    this.failed = true;
    this.worker.terminate();
    this.pending.forEach((t) => t.reject(Error("Worker beendet.")));
    this.pending.clear();
  }
}

let render: Channel, edit: Channel | undefined, file: File;
let sizes: Size[] = [],
  pages: HTMLElement[] = [],
  changes: Change[] = [],
  saved: Change[] = [];
let cursor = 0,
  current = 0,
  zoom = 100,
  busy = false,
  placing = false,
  timer = 0;
let reorganized = false;
const dirty = () =>
  reorganized ||
  cursor !== saved.length ||
  saved.some((n, i) => n !== changes[i]);
function status(message = "", duration = 3500) {
  clearTimeout(timer);
  el("status").textContent = message;
  if (duration) timer = window.setTimeout(() => status("", 0), duration);
}
function controls() {
  for (const id of [
    "pages",
    "tools",
    "pen",
    "highlight",
    "images",
    "export",
    "forms",
    "ocr",
  ])
    button(id).disabled = busy;
  button("open").disabled =
    button("note").disabled =
    button("download").disabled =
      busy;
  button("undo").disabled = busy || !cursor;
  button("redo").disabled = busy || cursor === changes.length;
  button("prev").disabled = !current;
  button("next").disabled = current === sizes.length - 1;
  button("zoomIn").disabled = zoom >= 300;
  button("zoomOut").disabled = zoom <= 25;
  el("zoom").textContent = zoom + "%";
  if (file) el("filename").textContent = (dirty() ? "• " : "") + file.name;
}
async function run(action: () => Promise<void>) {
  if (busy) return;
  busy = true;
  controls();
  try {
    await action();
  } catch (e) {
    status(String(e), 6000);
  } finally {
    busy = false;
    controls();
  }
}
function placingMode(value: boolean) {
  placing = value;
  button("note").setAttribute("aria-pressed", String(value));
  viewer.style.cursor = value ? "crosshair" : "";
  status(
    value ? "Auf die Seite klicken oder mit Enter mittig platzieren." : "",
  );
}
async function openFile(source?: File, replace = false) {
  if (
    !source ||
    (!replace && document.querySelector("dialog[open]")) ||
    busy ||
    (!replace && dirty() && !confirm("Ungespeicherte Änderungen verwerfen?"))
  )
    return;
  await run(async () => {
    deactivate();
    placingMode(false);
    status("PDF wird geöffnet …", 0);
    const candidate = new Channel(
      new Worker(new URL("./render.worker.ts", import.meta.url), {
        type: "module",
      }),
    );
    try {
      sizes = await candidate.call<Size[]>({ file: source });
    } catch (e) {
      candidate.close();
      throw e;
    }
    resetSearch();
    reorganized = replace;
    render?.close();
    edit?.close();
    edit = undefined;
    render = candidate;
    file = source;
    changes = [];
    saved = [];
    cursor = 0;
    el("landing").hidden = true;
    el("editor").hidden = false;
    page.max = el("total").textContent = String(sizes.length);
    if (!replace)
      zoom = Math.max(
        25,
        Math.min(
          100,
          Math.floor(((viewer.clientWidth - 48) * 75) / sizes[0].w),
        ),
      );
    layout(replace ? current : 0);
    status();
  });
}
button("open").onclick = () => picker.click();
picker.onchange = () => {
  openFile(picker.files?.[0]);
  picker.value = "";
};
window.ondragover = (e) => e.preventDefault();
window.ondrop = (e) => {
  e.preventDefault();
  openFile(e.dataTransfer?.files[0]);
};
window.onbeforeunload = (e) => {
  if (dirty() || (dialog.open && !input.readOnly && input.value.trim())) {
    e.preventDefault();
    e.returnValue = true;
  }
};

function marker(n: Note, existing = false) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = existing ? "marker imported" : "marker";
  b.title = n.text;
  b.setAttribute("aria-label", n.text);
  b.style.left = n.u * 100 + "%";
  b.style.top = n.v * 100 + "%";
  b.textContent = "✎";
  b.onclick = (e) => {
    e.stopPropagation();
    dialog.onclose = null;
    dialog.querySelector("label")!.textContent = "Notiz";
    button("add").hidden = true;
    button("cancel").textContent = "Schließen";
    input.readOnly = true;
    input.value = n.text;
    dialog.showModal();
  };
  return b;
}
function overlays() {
  viewer
    .querySelectorAll(".marker:not(.imported),.stroke")
    .forEach((m) => m.remove());
  for (const n of changes.slice(0, cursor))
    pages[n.index].append("points" in n ? drawStroke(n) : marker(n));
}

// At most one raster request in flight. Drop stale results after zoom or scroll.
const visible = new Set<HTMLElement>();
let painting = false;
async function paint() {
  if (painting) return;
  painting = true;
  try {
    while (true) {
      // Render the requested page before adjacent pages in the prefetch band.
      const needsPaint = (p: HTMLElement) =>
        !p.querySelector("canvas") && !p.dataset.failed;
      const target = pages[current];
      const p =
        visible.has(target) && needsPaint(target)
          ? target
          : [...visible].find(needsPaint);
      if (!p) break;
      const index = Number(p.dataset.page) - 1;
      const scale = Math.min(
        devicePixelRatio,
        4096 / Math.max(p.clientWidth, p.clientHeight),
        Math.sqrt(4e6 / (p.clientWidth * p.clientHeight)),
      );
      const w = Math.max(1, Math.round(p.clientWidth * scale)),
        h = Math.max(1, Math.round(p.clientHeight * scale));
      try {
        const { pixels, notes } = await render.call<Rendered>({ index, w, h });
        if (!visible.has(p)) continue;
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        c.style.width = c.style.height = "100%";
        c.getContext("2d")!.putImageData(new ImageData(pixels, w, h), 0, 0);
        p.prepend(c);
        for (const n of notes) p.append(marker(n, true));
      } catch (e) {
        if (visible.has(p)) {
          p.dataset.failed = "true";
          status(String(e));
        }
      }
    }
  } finally {
    painting = false;
  }
}
const observer = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      const p = entry.target as HTMLElement;
      if (!p.isConnected) continue;
      if (entry.isIntersecting) visible.add(p);
      else {
        visible.delete(p);
        p.querySelectorAll("canvas,.imported").forEach((e) => e.remove());
      }
    }
    paint();
  },
  { root: viewer, rootMargin: "250px 0px" },
);
function layout(index: number) {
  viewer.style.setProperty("--ink-width", (2 * zoom) / 75 + "px");
  observer.disconnect();
  visible.clear();
  pages = sizes.map(({ w, h }, i) => {
    const p = document.createElement("div");
    p.className = "page";
    p.dataset.page = String(i + 1);
    p.setAttribute("aria-label", "Seite " + (i + 1));
    p.style.width = Math.max(1, (w * zoom) / 75) + "px";
    p.style.height = Math.max(1, (h * zoom) / 75) + "px";
    p.onclick = (e) => {
      if (!placing || busy) return;
      const box = p.getBoundingClientRect();
      add(i, {
        u: (e.clientX - box.left) / box.width,
        v: (e.clientY - box.top) / box.height,
      });
    };
    observer.observe(p);
    return p;
  });
  const fragment = document.createDocumentFragment();
  for (const p of pages) fragment.append(p);
  viewer.replaceChildren(fragment);
  overlays();
  go(index);
}
function go(index: number) {
  current = Math.max(0, Math.min(pages.length - 1, index));
  page.value = String(current + 1);
  pages[current].scrollIntoView({ block: "start", inline: "nearest" });
  controls();
}
viewer.onscroll = () => {
  const top = viewer.getBoundingClientRect().top + viewer.clientHeight * 0.3;
  let lo = 0,
    hi = pages.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pages[mid].getBoundingClientRect().bottom < top) lo = mid + 1;
    else hi = mid;
  }
  current = lo;
  if (document.activeElement !== page) page.value = String(current + 1);
  controls();
};
page.onchange = () => go(Math.floor(Number(page.value) || 1) - 1);
page.onkeydown = (e) => {
  if (e.key === "Enter") page.blur();
};
button("prev").onclick = () => go(current - 1);
button("next").onclick = () => go(current + 1);
button("zoomIn").onclick = () => {
  zoom += Math.min(25, 300 - zoom);
  layout(current);
};
button("zoomOut").onclick = () => {
  zoom -= Math.min(25, zoom - 25);
  layout(current);
};
input.oninput = () => {
  input.setCustomValidity(input.value.trim() ? "" : "Bitte Text eingeben.");
};
button("note").onclick = () => placingMode(!placing);
function add(index: number, pos: Position) {
  placingMode(false);
  dialog.querySelector("label")!.textContent = "Neue Notiz";
  button("add").hidden = false;
  button("cancel").textContent = "Abbrechen";
  input.readOnly = false;
  input.setCustomValidity("");
  dialog.returnValue = "";
  input.value = "";
  dialog.onclose = () => {
    const text = input.value.trim();
    if (dialog.returnValue !== "add" || !text) return;
    run(async () => {
      status("Notiz wird hinzugefügt …", 0);
      const point = await render.call<{ x: number; y: number }>({
        index,
        ...pos,
        point: true,
      });
      const edit = await editing();
      await edit.call({ op: "add", index, ...point, text });
      changes.splice(cursor++, Infinity, { index, ...pos, text });
      overlays();
      status();
    });
  };
  dialog.showModal();
}
for (const op of ["undo", "redo"])
  button(op).onclick = () =>
    run(async () => {
      await edit!.call({ op });
      cursor += op === "undo" ? -1 : 1;
      overlays();
    });
button("download").onclick = () =>
  run(async () => {
    const blob = await snapshot();
    const link = document.createElement("a");
    link.download = file.name;
    link.href = URL.createObjectURL(blob);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    reorganized = false;
    saved = changes.slice(0, cursor);
    status("Download gestartet.");
  });
window.onkeydown = (e) => {
  if (
    document.querySelector("dialog[open]") ||
    (e.target instanceof HTMLInputElement && e.target.type === "search")
  )
    return;
  if (
    placing &&
    e.key === "Enter" &&
    (e.target === button("note") || e.target === viewer)
  ) {
    e.preventDefault();
    add(current, { u: 0.5, v: 0.5 });
    return;
  }
  if (e.key === "Escape") {
    deactivate();
    placingMode(false);
  }
  if (!(e.ctrlKey || e.metaKey)) return;
  const key = e.key.toLowerCase();
  if (key === "o") {
    e.preventDefault();
    button("open").click();
  }
  if (!file || e.target === page) return;
  const id =
    key === "s"
      ? "download"
      : key === "z"
        ? e.shiftKey
          ? "redo"
          : "undo"
        : key === "y"
          ? "redo"
          : "";
  if (id) {
    e.preventDefault();
    button(id).click();
  }
};

async function editing() {
  if (!edit) {
    const engine = new Channel(
      new Worker(new URL("./edit.worker.ts", import.meta.url), {
        type: "module",
      }),
    );
    try {
      await engine.call({ file });
      edit = engine;
    } catch (e) {
      engine.close();
      throw e;
    }
  }

  return edit;
}
async function snapshot() {
  if (!edit) return file;
  const bytes = await edit.call<Uint8Array<ArrayBuffer>>({ op: "save" });
  return new File([bytes], file.name, { type: "application/pdf" });
}
const resetSearch = setupSearch(
  button("search"),
  viewer,
  <T>(msg: object) => render.call<T>(msg),
  go,
);
async function replace(updated: File) {
  await openFile(updated, true);
  if (file !== updated) throw Error("Änderung konnte nicht geöffnet werden.");
}
setupPages(button("pages"), snapshot, replace);
setupImages(button("images"), snapshot);
setupOcr(button("ocr"), snapshot, replace);
const deactivate = setupInk(
  button("pen"),
  button("highlight"),
  viewer,
  (stroke) =>
    run(async () => {
      const { index, highlight } = stroke;
      // One affine transform per gesture, including page rotation and crop.
      const [a, b, c] = await Promise.all(
        [
          [0, 0],
          [1, 0],
          [0, 1],
        ].map(([u, v]) =>
          render.call<{ x: number; y: number }>({ index, u, v, point: true }),
        ),
      );
      const points = stroke.points.map(({ u, v }) => ({
        x: a.x + u * (b.x - a.x) + v * (c.x - a.x),
        y: a.y + u * (b.y - a.y) + v * (c.y - a.y),
      }));
      await (await editing()).call({ op: "ink", index, points, highlight });
      changes.splice(cursor++, Infinity, stroke);
      overlays();
    }),
);
button("note").addEventListener("click", deactivate, true);
for (const id of ["pen", "highlight", "pages", "search"])
  button(id).addEventListener(
    "click",
    () => {
      if (id === "pages" || id === "search") deactivate();
      placingMode(false);
    },
    true,
  );
button("tools").onclick = () => openTools(file ? snapshot : undefined, status);
setupForms(button("forms"), snapshot, replace);
setupExport(button("export"), snapshot);

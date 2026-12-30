import "./search.css";

type Word = {
  start: number;
  end: number;
  u: number;
  v: number;
  r: number;
  b: number;
};
type Layer = { text: string; words: Word[]; rotation: number };

export function setupSearch(
  button: HTMLButtonElement,
  viewer: HTMLElement,
  call: <T>(msg: object) => Promise<T>,
  go: (index: number) => void,
) {
  const panel = document.createElement("div");
  panel.className = "pdf-search";
  panel.role = "search";
  panel.hidden = true;
  panel.id = "find-panel";
  panel.innerHTML = `
    <input type="search" aria-label="Im PDF suchen" placeholder="Im PDF suchen">
    <output></output>
    <button aria-label="Vorheriger Treffer" disabled>↑</button>
    <button aria-label="Nächster Treffer" disabled>↓</button>
    <button aria-label="Suche schließen">×</button>`;
  document.body.append(panel);
  button.setAttribute("aria-controls", panel.id);
  button.setAttribute("aria-expanded", "false");
  const input = panel.querySelector("input")!;
  const output = panel.querySelector("output")!;
  const [prev, next, close] = panel.querySelectorAll("button");
  const context = document.createElement("canvas").getContext("2d")!;
  context.font = "100px sans-serif";
  const layers = new WeakMap<HTMLElement, Layer>();
  let query = "",
    generation = 0,
    timer = 0,
    current = 0,
    total = 0;
  let counts: number[] = [];
  let selected: { index: number; hit: number } | undefined;
  let reveal = false;
  function redraw(page: HTMLElement) {
    const data = layers.get(page);
    if (!data) return;
    const index = Number(page.dataset.page) - 1;
    const container = document.createElement("div");
    container.className = "pdf-text";
    const hits = query
      ? Array.from(
          data.text.matchAll(
            new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu"),
          ),
          (m) => m.index,
        )
      : [];
    const width = page.clientWidth,
      height = page.clientHeight;
    let hit = 0;
    for (const { start, end, u, v, r, b } of data.words) {
      const w = Math.abs(u - r) * width,
        h = Math.abs(v - b) * height;
      if (!w || !h) continue;
      const word = data.text.slice(start, end);
      const span = document.createElement("span");
      const length = context.measureText(word).width;
      if (!length) continue;
      const sx = (data.rotation % 2 ? h : w) / length;
      const sy = (data.rotation % 2 ? w : h) / 100;
      span.style.cssText = `left:${u * 100}%;top:${v * 100}%;transform:rotate(${data.rotation * 90}deg) scale(${sx},${sy})`;
      while (hit < hits.length && hits[hit] + query.length <= start) hit++;
      let pos = start;
      for (let j = hit; j < hits.length && hits[j] < end; j++) {
        const a = Math.max(start, hits[j]),
          b = Math.min(end, hits[j] + query.length);
        if (a > pos) span.append(data.text.slice(pos, a));
        const mark = document.createElement("mark");
        if (selected?.index === index && selected.hit === j)
          mark.className = "active";
        mark.textContent = data.text.slice(a, b);
        span.append(mark);
        pos = b;
      }
      if (pos < end) span.append(data.text.slice(pos, end));
      container.append(span);
    }
    page.querySelector(".pdf-text")?.remove();
    page.querySelector("canvas")?.after(container);
    const target = container.querySelector(".active");
    if (target && reveal) {
      reveal = false;
      target.scrollIntoView({ block: "center", inline: "nearest" });
    }
  }
  function refresh() {
    viewer.querySelectorAll<HTMLElement>(".page:has(canvas)").forEach(redraw);
  }

  // Text layers follow the raster lifetime, including eviction and zoom.
  new MutationObserver((records) => {
    for (const record of records) {
      const page = record.target as HTMLElement;
      for (const node of record.removedNodes) {
        if (node instanceof HTMLCanvasElement) {
          layers.delete(page);
          page.querySelector(".pdf-text")?.remove();
        }
      }
      for (const node of record.addedNodes) {
        if (!(node instanceof HTMLCanvasElement) || !node.isConnected) continue;
        const index = Number(page.dataset.page) - 1;
        call<Layer>({ text: true, index })
          .then((data) => {
            if (!node.isConnected) return;
            layers.set(page, data);
            redraw(page);
          })
          .catch(() => {
            /* The raster remains usable if text extraction fails. */
          });
      }
    }
  }).observe(viewer, { childList: true, subtree: true });

  function update() {
    output.value = total ? `${current + 1} / ${total}` : "";
    prev.disabled = next.disabled = !total;
  }
  function move(delta: number) {
    if (!total) return;
    current = (current + delta + total) % total;
    let hit = current,
      index = 0;
    while (hit >= counts[index]) hit -= counts[index++];
    selected = { index, hit };
    reveal = true;
    go(index);
    refresh();
    update();
  }
  function clear() {
    generation++;
    clearTimeout(timer);
    current = total = 0;
    counts = [];
    query = "";
    selected = undefined;
    reveal = false;
    update();
    refresh();
  }
  async function scan(id: number) {
    query = input.value.trim();
    refresh();
    const pages = viewer.children.length;
    let failed = false;
    for (let index = 0; index < pages; index++) {
      let count = 0;
      try {
        count = await call<number>({ text: true, index, query });
      } catch {
        failed = true;
      }
      if (id !== generation) return;
      counts.push(count);
      total += count;
      if (count && !selected) move(0);
      if (count) update();
    }
    if (!total) output.value = failed ? "Lesefehler" : "Kein Treffer";
    else if (failed) output.value += " *";
  }
  input.oninput = () => {
    clear();
    if (!input.value.trim()) return;
    output.value = "Suche …";
    const id = generation;
    timer = window.setTimeout(() => scan(id), 180);
  };
  function reset() {
    panel.hidden = true;
    button.setAttribute("aria-expanded", "false");
    input.value = "";
    clear();
  }
  function open() {
    panel.hidden = false;
    button.setAttribute("aria-expanded", "true");
    panel.style.top = viewer.getBoundingClientRect().top + 8 + "px";
    input.focus();
    input.select();
  }
  new ResizeObserver(() => {
    if (!panel.hidden)
      panel.style.top = viewer.getBoundingClientRect().top + 8 + "px";
  }).observe(viewer);
  button.onclick = () => (panel.hidden ? open() : reset());
  prev.onclick = () => move(-1);
  next.onclick = () => move(1);
  close.onclick = () => {
    reset();
    button.focus();
  };
  input.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      move(e.shiftKey ? -1 : 1);
    }
  };
  window.addEventListener("keydown", (e) => {
    if (!viewer.clientHeight || document.querySelector("dialog[open]")) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
      e.preventDefault();
      open();
    }
    if (!panel.hidden && e.key === "Escape") {
      e.preventDefault();
      close.click();
    }
  });
  return reset;
}

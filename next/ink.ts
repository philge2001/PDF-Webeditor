type Sample = { u: number; v: number };
export type Stroke = { index: number; points: Sample[]; highlight: boolean };

function update(layer: HTMLElement, stroke: Stroke) {
  const [a, b] = stroke.points;
  if (stroke.highlight) {
    Object.assign(layer.style, {
      left: Math.min(a.u, b.u) * 100 + "%",
      top: Math.min(a.v, b.v) * 100 + "%",
      width: Math.abs(a.u - b.u) * 100 + "%",
      height: Math.abs(a.v - b.v) * 100 + "%",
    });
  } else {
    // Append only new vertices during dragging.
    const line = layer.querySelector("polyline")!;
    const vertices = line.points;
    for (let i = vertices.numberOfItems; i < stroke.points.length; i++) {
      const p = stroke.points[i];
      const vertex = line.ownerSVGElement!.createSVGPoint();
      vertex.x = p.u;
      vertex.y = p.v;
      vertices.appendItem(vertex);
    }
  }
}

export function drawStroke(stroke: Stroke): HTMLElement {
  const layer = document.createElement("div");
  layer.className = "stroke";
  layer.style.cssText = "position:absolute;pointer-events:none;inset:0";
  if (stroke.highlight) {
    layer.style.background = "#ffdb00";
    layer.style.mixBlendMode = "multiply";
  } else {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 1 1");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.style.cssText = "width:100%;height:100%;display:block";
    const line = document.createElementNS(ns, "polyline");
    line.style.cssText =
      "fill:none;stroke:#1a59e6;stroke-linecap:round;stroke-linejoin:round;vector-effect:non-scaling-stroke;stroke-width:var(--ink-width,2.67px)";
    svg.append(line);
    layer.append(svg);
  }
  update(layer, stroke);
  return layer;
}

export function setupInk(
  pen: HTMLButtonElement,
  highlight: HTMLButtonElement,
  viewer: HTMLElement,
  submit: (stroke: Stroke) => void,
) {
  let tool: HTMLButtonElement | undefined;
  let cancel: (() => void) | undefined;

  function select(button?: HTMLButtonElement) {
    cancel?.();
    tool = button;
    pen.setAttribute("aria-pressed", String(tool === pen));
    highlight.setAttribute("aria-pressed", String(tool === highlight));
    viewer.style.touchAction = tool ? "none" : "";
    viewer.style.cursor = tool ? "crosshair" : "";
  }
  for (const button of [pen, highlight]) {
    button.addEventListener("click", () =>
      select(button === tool ? undefined : button),
    );
  }

  viewer.addEventListener("pointerdown", (event) => {
    if (
      !tool ||
      tool.disabled ||
      cancel ||
      !event.isPrimary ||
      event.button !== 0
    )
      return;
    const page = (event.target as Element).closest<HTMLElement>(".page");
    if (!page || (event.target as Element).closest("button")) return;
    event.preventDefault();
    const id = event.pointerId;
    viewer.setPointerCapture(id);
    const clamp = (x: number) => Math.min(1, Math.max(0, x));
    const sample = (e: PointerEvent) => {
      const rect = page.getBoundingClientRect();
      return {
        u: clamp((e.clientX - rect.left) / rect.width),
        v: clamp((e.clientY - rect.top) / rect.height),
      };
    };
    const first = sample(event);
    const stroke = {
      index: Number(page.dataset.page) - 1,
      highlight: tool === highlight,
      points: tool === highlight ? [first, first] : [first],
    };
    const preview = drawStroke(stroke);
    page.append(preview);
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const stop = () => {
      controller.abort();
      preview.remove();
      if (viewer.hasPointerCapture(id)) viewer.releasePointerCapture(id);
      cancel = undefined;
    };
    cancel = stop;
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      if (!page.isConnected) return stop();
      const p = sample(e);
      const last = stroke.points.at(-1)!;
      if (stroke.highlight) stroke.points[1] = p;
      else if (p.u !== last.u || p.v !== last.v) stroke.points.push(p);
      update(preview, stroke);
    };
    viewer.addEventListener("pointermove", move, options);
    viewer.addEventListener(
      "lostpointercapture",
      (e) => {
        if (e.pointerId === id) stop();
      },
      options,
    );
    viewer.addEventListener(
      "pointerup",
      (e) => {
        if (e.pointerId !== id) return;
        move(e);
        stop();
        if (!page.isConnected || stroke.points.length < 2) return;
        const end = stroke.points[1];
        if (stroke.highlight && (end.u === first.u || end.v === first.v))
          return;
        submit(stroke);
      },
      options,
    );
  });
  return () => select();
}

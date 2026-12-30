// Included only in the packaged full editor. Wait for the eframe drop listener.
if (window.opener && location.hash === "#transfer") {
  const { port1, port2 } = new MessageChannel();
  const canvas = document.getElementById("app");
  const observer = new MutationObserver(() => {
    if (!canvas.classList.contains("ready")) return;
    observer.disconnect();
    window.opener.postMessage("editor-ready", location.origin, [port2]);
    window.opener = null;
    history.replaceState(null, "", location.pathname);
  });
  port1.onmessage = ({ data }) => {
    if (!(data instanceof File)) return;
    port1.close();
    const transfer = new DataTransfer();
    // An empty path skips the desktop path handler. The web importer assigns Dokument.pdf.
    transfer.items.add(new File([data], "", { type: "application/pdf" }));
    const drop = new DragEvent("drop", {
      bubbles: true,
      cancelable: true,
      dataTransfer: transfer,
    });
    if (!canvas.dispatchEvent(drop)) {
      document.title = "PDF Webeditor · Kopie";
      const banner = document.createElement("div");
      banner.textContent =
        "Dokument.pdf · Kopie · Änderungen in diesem Tab speichern";
      banner.style.cssText =
        "position:fixed;bottom:15px;left:50%;transform:translateX(-50%);background:#123155;color:white;padding:10px 18px;border-radius:8px;pointer-events:none;z-index:100";
      document.body.append(banner);
      setTimeout(() => banner.remove(), 5000);
    } else alert("PDF bitte im ersten Tab herunterladen und hier öffnen.");
  };
  observer.observe(canvas, { attributes: true, attributeFilter: ["class"] });
}

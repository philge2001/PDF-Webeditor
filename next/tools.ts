// Use a private message port, so the file never goes in a URL or persistent storage.
export function openTools(
  snapshot: (() => Promise<File>) | undefined,
  status: (text: string) => void,
) {
  if (!snapshot) {
    window.open("./classic/", "_blank", "noopener");
    return;
  }
  const tab = window.open("./classic/#transfer", "_blank");
  if (!tab) {
    status("Bitte Pop-ups für diese Seite erlauben.");
    return;
  }
  const finish = () => {
    clearTimeout(timeout);
    window.removeEventListener("message", ready);
  };
  const timeout = window.setTimeout(() => {
    finish();
    status(
      "Übertragung fehlgeschlagen. Bitte die PDF herunterladen und im neuen Tab öffnen.",
    );
  }, 120000);
  const file = snapshot();
  file.catch((error) => {
    finish();
    tab.close();
    status(String(error));
  });
  async function ready(event: MessageEvent) {
    if (
      event.source !== tab ||
      event.origin !== location.origin ||
      event.data !== "editor-ready" ||
      !event.ports[0]
    )
      return;
    finish();
    const port = event.ports[0];
    try {
      port.postMessage(await file);
      status("Kopie im neuen Tab. Änderungen dort separat speichern.");
    } catch (error) {
      status(String(error));
    } finally {
      port.close();
    }
  }
  window.addEventListener("message", ready);
}

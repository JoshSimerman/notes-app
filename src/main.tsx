import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
if (import.meta.env.PROD && navigator.serviceWorker) {
  const installed = !!navigator.serviceWorker.controller;
  let updated = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    updated = installed;
  });
  // A new version takes over once the app is out of sight with no note open.
  document.addEventListener("visibilitychange", () => {
    if (updated && document.hidden && !document.querySelector("dialog[open]"))
      window.location.reload();
  });
  navigator.serviceWorker.register("/sw.js").catch(() => {
    /* Offline or signed out; the installed version keeps working. */
  });
  // Ask the browser not to clear an installed app's notes to free up space.
  if (matchMedia("(display-mode: standalone)").matches)
    void navigator.storage?.persist?.();
}

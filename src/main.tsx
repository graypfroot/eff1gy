import "@fontsource-variable/nunito";
import "@fontsource-variable/atkinson-hyperlegible-next";
import "@fontsource/opendyslexic/400.css";
import "@fontsource/opendyslexic/700.css";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { followAccent } from "./accent";
import { loadLanguage, resolve } from "./locale";
import { getSettings } from "./settings";

followAccent();

void loadLanguage(resolve(getSettings().language))
  .catch(() => {})
  .finally(() => {
    createRoot(document.getElementById("root")!).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  });

if (!("desktop" in window) && import.meta.env.PROD && location.protocol === "https:" && "serviceWorker" in navigator) {
  void navigator.serviceWorker.register("./sw.js").catch(() => {});
}

"use client";

import { useEffect } from "react";

/**
 * Registra el Service Worker PWA (`/sw.js`) de forma progresiva y segura
 * únicamente en contextos HTTPS o `localhost`. Nunca cachea rutas privadas ni
 * datos financieros (`public/sw.js`, `RN-01`).
 */
export function PwaRegistrar() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    const isSecureContextForSw =
      window.location.protocol === "https:" ||
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1";

    if (!isSecureContextForSw) {
      return;
    }

    function registerServiceWorker() {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .catch(() => {
          // Degradación silenciosa si el navegador bloquea Service Workers (ej. modo privado)
        });
    }

    if (document.readyState === "complete") {
      registerServiceWorker();
      return;
    }

    window.addEventListener("load", registerServiceWorker, { once: true });
    return () => {
      window.removeEventListener("load", registerServiceWorker);
    };
  }, []);

  return null;
}

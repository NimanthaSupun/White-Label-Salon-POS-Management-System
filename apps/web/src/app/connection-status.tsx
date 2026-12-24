"use client";
import { useEffect, useState } from "react";
export function ConnectionStatus() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if (
      process.env.NODE_ENV === "production" &&
      "serviceWorker" in navigator &&
      window.isSecureContext
    ) {
      void navigator.serviceWorker
        .register("/sw.js", { updateViaCache: "none" })
        .catch(() => {
          /* The online site also works without a service worker. */
        });
    }
    const update = () => setOffline(!navigator.onLine);
    // Stop native and React form submissions before any client action can run.
    const guard = (event: SubmitEvent) => {
      if (!navigator.onLine) {
        event.preventDefault();
        event.stopImmediatePropagation();
        setOffline(true);
      }
    };
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    window.addEventListener("submit", guard, true);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      window.removeEventListener("submit", guard, true);
    };
  }, []);
  return offline ? (
    <aside role="alert" className="connection-warning">
      Offline. Reconnect to continue. Check any interrupted payment before
      retrying. Nothing is queued.
    </aside>
  ) : null;
}

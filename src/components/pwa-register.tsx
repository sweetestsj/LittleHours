"use client";

import { useEffect } from "react";
import { withBasePath } from "@/lib/base-path";

export function PwaRegister() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    let isMounted = true;

    const syncServiceWorker = async () => {
      try {
        if (!isMounted) return;
        const isLocalDev =
          window.location.hostname === "localhost" ||
          window.location.hostname === "127.0.0.1";

        if (isLocalDev) {
          // Unregister any old dev service workers so Next.js dev chunks never go stale
          const registrations =
            await navigator.serviceWorker.getRegistrations();
          await Promise.all(registrations.map((reg) => reg.unregister()));
          return;
        }

        await navigator.serviceWorker.register(withBasePath("/sw.js"), {
          scope: withBasePath("/"),
        });
      } catch {
        // Safely ignore registration errors in unsupported or restricted environments
      }
    };

    void syncServiceWorker();

    return () => {
      isMounted = false;
    };
  }, []);

  return null;
}

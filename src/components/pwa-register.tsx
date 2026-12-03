"use client";

import { useEffect } from "react";

export function PwaRegister() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    let isMounted = true;

    const register = async () => {
      try {
        if (!isMounted) return;
        await navigator.serviceWorker.register("/sw.js", {
          scope: "/",
        });
      } catch {
        // Safely ignore registration errors in unsupported or restricted environments
      }
    };

    register();

    return () => {
      isMounted = false;
    };
  }, []);

  return null;
}

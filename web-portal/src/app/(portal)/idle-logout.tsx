"use client";

// FR-1.4 / SEC-3: if the user does nothing on the page for the timeout, log out.
// The server-side cookie also expires after the same time, so even with this page
// closed or JavaScript off, the next request after 15 minutes goes to /login.
import { useEffect } from "react";

const ACTIVITY_EVENTS = ["mousemove", "mousedown", "keydown", "scroll", "touchstart"] as const;

export function IdleLogout({ timeoutMinutes }: { timeoutMinutes: number }) {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        // A full page load on purpose: /auth/logout is a route handler that clears the cookie
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.href = "/auth/logout?reason=idle";
      }, timeoutMinutes * 60 * 1000);
    };
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => {
      clearTimeout(timer);
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [timeoutMinutes]);

  return null;
}

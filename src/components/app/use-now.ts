"use client";

import { useSyncExternalStore } from "react";

// The device's clock and time zone, for what shows times as the user lives
// them. Neither is known while the server renders, so both are null until
// the page is hydrated: show nothing time-bound before then.

function everySecond(onTick: () => void) {
  const timer = setInterval(onTick, 1000);
  return () => clearInterval(timer);
}

/** The time now, to the second, ticking every second. */
export function useNow(): number | null {
  return useSyncExternalStore(
    everySecond,
    () => Math.floor(Date.now() / 1000) * 1000,
    () => null,
  );
}

const never = () => () => {};

/** The device's time zone, e.g. `Europe/Belgrade`. */
export function useTimeZone(): string | null {
  return useSyncExternalStore(
    never,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    () => null,
  );
}

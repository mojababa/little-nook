"use client";

import { useSyncExternalStore } from "react";

// The device's clock and time zone, for what shows times as the user lives
// them. Neither is known while the server renders, so both are null until
// the page is hydrated: show nothing time-bound before then.

const toSecond = (ms: number) => Math.floor(ms / 1000) * 1000;

/** The clock all `useNow()` callers share, read the same until it ticks. */
let second: number | null = null;
const listeners = new Set<() => void>();
let ticking: ReturnType<typeof setInterval> | undefined;

function tick() {
  second = toSecond(Date.now());
  for (const listener of listeners) listener();
}

function everySecond(onTick: () => void) {
  listeners.add(onTick);
  if (listeners.size === 1) {
    // React reads the clock again once subscribed, without a notice.
    second = toSecond(Date.now());
    ticking = setInterval(tick, 1000);
  }
  return () => {
    listeners.delete(onTick);
    if (listeners.size > 0) return;
    clearInterval(ticking);
    // Read afresh next time, not from when the last one left.
    second = null;
  };
}

/** The time now, to the second, ticking every second. */
export function useNow(): number | null {
  return useSyncExternalStore(
    everySecond,
    () => (second ??= toSecond(Date.now())),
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

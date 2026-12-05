// Time worked, as the work timer and a project's sessions show it.

const pad = (value: number) => String(value).padStart(2, "0");

/** A running timer's time so far, like a stopwatch: `1:05:09`. */
export function clock(ms: number): string {
  const seconds = Math.max(Math.floor(ms / 1000), 0);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours}:${pad(minutes)}:${pad(seconds % 60)}`;
}

/** A duration in whole hours and minutes, the seconds dropped. */
export function hoursAndMinutes(ms: number): {
  hours: number;
  minutes: number;
} {
  const minutes = Math.max(Math.floor(ms / 60_000), 0);
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}

/**
 * The instant in the device's time zone, to the minute, as a
 * `datetime-local` input shows it: `2026-11-02T09:05`. `new Date()` reads
 * such a value back in the same time zone.
 */
export function localInputValue(instant: Date): string {
  return (
    `${instant.getFullYear()}-${pad(instant.getMonth() + 1)}-` +
    `${pad(instant.getDate())}T${pad(instant.getHours())}:` +
    pad(instant.getMinutes())
  );
}

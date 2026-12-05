import { describe, expect, test } from "vitest";

import { clock, hoursAndMinutes, localInputValue } from "./work-time";

describe("clock", () => {
  test("shows hours, minutes and seconds like a stopwatch", () => {
    expect(clock(0)).toBe("0:00:00");
    expect(clock(65_999)).toBe("0:01:05");
    expect(clock((26 * 3600 + 3 * 60 + 9) * 1000)).toBe("26:03:09");
  });

  test("shows no time below zero", () => {
    expect(clock(-5000)).toBe("0:00:00");
  });
});

describe("hoursAndMinutes", () => {
  test("splits a duration into whole hours and minutes", () => {
    expect(hoursAndMinutes(0)).toEqual({ hours: 0, minutes: 0 });
    expect(hoursAndMinutes(59_999)).toEqual({ hours: 0, minutes: 0 });
    expect(hoursAndMinutes(90 * 60_000)).toEqual({ hours: 1, minutes: 30 });
    expect(hoursAndMinutes(30 * 3600_000 + 60_000)).toEqual({
      hours: 30,
      minutes: 1,
    });
  });
});

describe("localInputValue", () => {
  test("is the instant's local time, to the minute, as a datetime-local input takes it", () => {
    const instant = new Date(2026, 10, 2, 9, 5, 42);

    expect(localInputValue(instant)).toBe("2026-11-02T09:05");
    expect(new Date(localInputValue(instant)).getTime()).toBe(
      new Date(2026, 10, 2, 9, 5).getTime(),
    );
  });
});

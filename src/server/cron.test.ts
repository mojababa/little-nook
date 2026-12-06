import { describe, expect, test } from "vitest";

import { isCronRequest } from "./cron";

const secret = "a-long-random-cron-secret";

describe("isCronRequest", () => {
  test("accepts the secret as a bearer token", () => {
    expect(isCronRequest(`Bearer ${secret}`, secret)).toBe(true);
  });

  test("refuses a missing, wrong or bare token", () => {
    expect(isCronRequest(null, secret)).toBe(false);
    expect(isCronRequest("Bearer not-the-secret", secret)).toBe(false);
    expect(isCronRequest(`Bearer ${secret}x`, secret)).toBe(false);
    expect(isCronRequest(secret, secret)).toBe(false);
  });

  test("refuses everyone while no secret is set", () => {
    expect(isCronRequest("Bearer ", undefined)).toBe(false);
    expect(isCronRequest("Bearer ", "")).toBe(false);
    expect(isCronRequest("Bearer undefined", undefined)).toBe(false);
  });
});

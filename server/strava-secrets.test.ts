import { describe, expect, it } from "vitest";

describe("Strava secrets", () => {
  it("STRAVA_CLIENT_ID is set and numeric", () => {
    const clientId = process.env.STRAVA_CLIENT_ID;
    expect(clientId).toBeDefined();
    expect(clientId).not.toBe("");
    expect(Number(clientId)).toBeGreaterThan(0);
  });

  it("STRAVA_CLIENT_SECRET is set and non-empty", () => {
    const clientSecret = process.env.STRAVA_CLIENT_SECRET;
    expect(clientSecret).toBeDefined();
    expect(clientSecret!.length).toBeGreaterThan(10);
  });
});

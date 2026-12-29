import { beforeEach, describe, expect, it } from "vitest";
import {
  cacheOfflineBusinesses,
  cacheOfflineIdentity,
  clearOfflineIdentity,
  readOfflineBusinesses,
  readOfflineIdentity,
  shouldUseOfflineIdentity,
} from "./offline-cache";

describe("offline identity/business cache", () => {
  beforeEach(() => localStorage.clear());

  it("round-trips identity and businesses", () => {
    cacheOfflineIdentity({ userId: "u1", email: "ejay@example.com" });
    cacheOfflineBusinesses("u1", [
      { id: "b1", name: "Reminder Coffee Shop", currency: "SAR", role: "owner" },
    ]);
    expect(readOfflineIdentity()).toEqual({ userId: "u1", email: "ejay@example.com" });
    expect(readOfflineBusinesses("u1")).toEqual([
      { id: "b1", name: "Reminder Coffee Shop", currency: "SAR", role: "owner" },
    ]);
    expect(readOfflineBusinesses("someone-else")).toEqual([]);
  });

  it("ignores corrupt cache and clears on sign-out", () => {
    localStorage.setItem("alanzalon-pos-offline-identity", "{broken");
    expect(readOfflineIdentity()).toBeNull();
    cacheOfflineIdentity({ userId: "u1", email: "" });
    cacheOfflineBusinesses("u1", [{ id: "b1", name: "X", currency: "SAR", role: "barista" }]);
    clearOfflineIdentity();
    expect(readOfflineIdentity()).toBeNull();
    expect(readOfflineBusinesses("u1")).toEqual([]);
  });

  it("filters invalid cached businesses", () => {
    localStorage.setItem(
      "alanzalon-pos-offline-businesses-u1",
      JSON.stringify([
        { id: "b1", name: "Ok", currency: "SAR", role: "cashier" },
        { id: "b2", name: "Bad role", currency: "SAR", role: "superuser" },
        { name: "No id", currency: "SAR", role: "owner" },
        "junk",
      ]),
    );
    expect(readOfflineBusinesses("u1").map((b) => b.id)).toEqual(["b1"]);
  });

  it("uses cached identity only when the session could not be verified", () => {
    // Real session present: never fall back.
    expect(shouldUseOfflineIdentity({ hasSession: true, sessionError: false, online: false })).toBe(false);
    // Clean signed-out while online: login screen must show.
    expect(shouldUseOfflineIdentity({ hasSession: false, sessionError: false, online: true })).toBe(false);
    // Airplane mode / expired token that cannot refresh: open offline.
    expect(shouldUseOfflineIdentity({ hasSession: false, sessionError: false, online: false })).toBe(true);
    expect(shouldUseOfflineIdentity({ hasSession: false, sessionError: true, online: true })).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { BOOT_SPLASH_TIMELINE, findCachedStoreLogo } from "./boot-splash";

const uploaded = "https://example.supabase.co/storage/v1/object/public/store-assets/b/logo.png";

function snapshot(logo: string, toggle: boolean): string {
  return JSON.stringify({
    products: [],
    orders: [],
    store: { name: "Reminder", owner: "", logo, address: "", contact: "", instagram: "" },
    settings: { itemDiscounts: true, currency: "SAR", paymentOptions: ["Cash"], useStoreLogoAsAppLogo: toggle },
  });
}

function fakeStorage(entries: Record<string, string>): Pick<Storage, "length" | "key" | "getItem"> {
  const keys = Object.keys(entries);
  return {
    length: keys.length,
    key: (i: number) => keys[i] ?? null,
    getItem: (k: string) => entries[k] ?? null,
  };
}

describe("boot splash store logo lookup", () => {
  it("finds the uploaded logo in the cached cloud snapshot when the toggle is ON", () => {
    const storage = fakeStorage({
      "alanzalon-pos-cloud-user1-biz1": snapshot(uploaded, true),
    });
    expect(findCachedStoreLogo(storage)).toBe(uploaded);
  });

  it("returns null when the toggle is OFF or no logo was uploaded", () => {
    expect(findCachedStoreLogo(fakeStorage({
      "alanzalon-pos-cloud-user1-biz1": snapshot(uploaded, false),
    }))).toBeNull();
    expect(findCachedStoreLogo(fakeStorage({
      "alanzalon-pos-cloud-user1-biz1": snapshot("", true),
    }))).toBeNull();
    expect(findCachedStoreLogo(fakeStorage({}))).toBeNull();
  });

  it("ignores queue/revision keys and corrupt snapshots", () => {
    const storage = fakeStorage({
      "alanzalon-pos-cloud-user1-biz1-queue": snapshot(uploaded, true),
      "alanzalon-pos-cloud-user1-biz1-revision": "7",
      "alanzalon-pos-cloud-user1-biz2": "{not json",
      "unrelated-key": snapshot(uploaded, true),
    });
    expect(findCachedStoreLogo(storage)).toBeNull();
  });

  it("also reads the legacy local snapshot", () => {
    const storage = fakeStorage({ "alanzalon-pos-v2": snapshot(uploaded, true) });
    expect(findCachedStoreLogo(storage)).toBe(uploaded);
  });

  it("keeps the whole animation fast with a hard stop", () => {
    const t = BOOT_SPLASH_TIMELINE;
    expect(t.fadeInMs).toBeLessThan(t.swapAtMs);
    expect(t.swapAtMs).toBeLessThan(t.fadeOutAtMs);
    expect(t.fadeOutAtMs + t.fadeOutMs).toBeLessThanOrEqual(t.hardStopMs);
    expect(t.hardStopMs).toBeLessThanOrEqual(2000);
  });
});

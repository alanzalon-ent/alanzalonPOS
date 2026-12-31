import { describe, expect, it } from "vitest";
import {
  BOOT_SPLASH_TIMELINE,
  PARTNERSHIP_TIMELINE,
  findCachedStoreBrand,
  findCachedStoreLogo,
} from "./boot-splash";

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

  it("keeps the pre-login AE flash to about half a second", () => {
    const t = BOOT_SPLASH_TIMELINE;
    expect(t.fadeInMs).toBeLessThanOrEqual(t.fadeOutAtMs);
    expect(t.fadeOutAtMs + t.fadeOutMs).toBeLessThanOrEqual(t.hardStopMs);
    expect(t.hardStopMs).toBeLessThanOrEqual(800);
  });

  it("keeps the partnership animation to two seconds with a hard stop", () => {
    const t = PARTNERSHIP_TIMELINE;
    expect(t.enterMs).toBeLessThan(t.fadeOutAtMs);
    expect(t.fadeOutAtMs + t.fadeOutMs).toBeLessThanOrEqual(t.hardStopMs);
    expect(t.hardStopMs).toBeLessThanOrEqual(2000);
    expect(t.waitForBrandMs).toBeLessThanOrEqual(1000);
  });

  it("finds the cached store brand for the partnership screen, toggle or not", () => {
    expect(findCachedStoreBrand(fakeStorage({
      "alanzalon-pos-cloud-user1-biz1": snapshot(uploaded, false),
    }))).toEqual({ name: "Reminder", logo: uploaded });
    expect(findCachedStoreBrand(fakeStorage({
      "alanzalon-pos-cloud-user1-biz1": snapshot("", true),
    }))).toEqual({ name: "Reminder", logo: null });
    expect(findCachedStoreBrand(fakeStorage({}))).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { appLogoSrc, DEFAULT_APP_LOGO, emptyPosState, getPosState, parsePosSnapshot, pos, replacePosState } from "./pos-store";
import { buildCloudPatch, cloudRowsToSnapshot, settingsToCloud } from "./cloud-pos-data";

const uploaded = "https://example.supabase.co/storage/v1/object/public/store-assets/b/logo.png";

describe("app logo branding selection", () => {
  it("defaults to the bundled Alanzalon Enterprise logo", () => {
    expect(DEFAULT_APP_LOGO).toBe("/alanzalon-enterprise-logo.png");
    expect(appLogoSrc({}, { logo: "" })).toBe(DEFAULT_APP_LOGO);
    expect(appLogoSrc({ useStoreLogoAsAppLogo: false }, { logo: uploaded })).toBe(DEFAULT_APP_LOGO);
  });

  it("uses the uploaded store logo only when the toggle is ON and a logo exists", () => {
    expect(appLogoSrc({ useStoreLogoAsAppLogo: true }, { logo: uploaded })).toBe(uploaded);
    expect(appLogoSrc({ useStoreLogoAsAppLogo: true }, { logo: "" })).toBe(DEFAULT_APP_LOGO);
    expect(appLogoSrc({ useStoreLogoAsAppLogo: true }, { logo: "   " })).toBe(DEFAULT_APP_LOGO);
  });

  it("persists the toggle in the local snapshot (legacy snapshots default OFF)", () => {
    const base = {
      products: [], orders: [],
      store: { name: "Reminder", owner: "", logo: uploaded, address: "", contact: "", instagram: "" },
      settings: { itemDiscounts: true, currency: "SAR", paymentOptions: ["Cash"] },
    };
    expect(parsePosSnapshot(JSON.stringify(base))?.settings?.useStoreLogoAsAppLogo).toBe(false);
    const on = { ...base, settings: { ...base.settings, useStoreLogoAsAppLogo: true } };
    expect(parsePosSnapshot(JSON.stringify(on))?.settings?.useStoreLogoAsAppLogo).toBe(true);
  });

  it("syncs the toggle through store_details jsonb (no migration)", () => {
    const state = {
      settings: {
        itemDiscounts: true, currency: "SAR" as const, paymentOptions: ["Cash"],
        vatRate: 0.15, vatIncluded: false, specialRequests: [], useStoreLogoAsAppLogo: true,
      },
      store: { name: "Reminder", owner: "", logo: uploaded, address: "", contact: "", instagram: "" },
    };
    const cloud = settingsToCloud(state);
    expect((cloud["store_details"] as Record<string, unknown>)["useStoreLogoAsAppLogo"]).toBe(true);
    const snapshot = cloudRowsToSnapshot({
      business: { id: "b", name: "Reminder", currency: "SAR" } as never,
      settings: {
        business_id: "b", vat_rate: 15, vat_included: false, item_discounts: true,
        payment_options: ["Cash"], special_requests: [], currency: "SAR",
        store_details: cloud["store_details"], updated_at: new Date().toISOString(),
      } as never,
      products: [], orders: [], shifts: [], movements: [], revision: 1, userId: "u",
    });
    expect(snapshot.settings?.useStoreLogoAsAppLogo).toBe(true);
    expect(snapshot.store?.logo).toBe(uploaded);
    expect(appLogoSrc(snapshot.settings, snapshot.store)).toBe(uploaded);
  });
  it("uploading a logo auto-enables the toggle in one atomic change", () => {
    replacePosState(emptyPosState());
    expect(getPosState().settings.useStoreLogoAsAppLogo).toBe(false);
    const before = getPosState();
    pos.applyStoreLogo(uploaded);
    const after = getPosState();
    expect(after.store.logo).toBe(uploaded);
    expect(after.settings.useStoreLogoAsAppLogo).toBe(true);
    expect(appLogoSrc(after.settings, after.store)).toBe(uploaded);
    // One cloud settings patch carries logo + toggle together.
    const patch = buildCloudPatch(before, after);
    const details = (patch.settings as Record<string, unknown>)["store_details"] as Record<string, unknown>;
    expect(details["logo"]).toBe(uploaded);
    expect(details["useStoreLogoAsAppLogo"]).toBe(true);
    // Toggle OFF immediately reverts branding to the default.
    pos.setUseStoreLogoAsAppLogo(false);
    expect(appLogoSrc(getPosState().settings, getPosState().store)).toBe(DEFAULT_APP_LOGO);
    // Removing the logo also reverts to the default.
    pos.setUseStoreLogoAsAppLogo(true);
    pos.applyStoreLogo("");
    expect(appLogoSrc(getPosState().settings, getPosState().store)).toBe(DEFAULT_APP_LOGO);
  });
});

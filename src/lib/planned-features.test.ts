import { beforeEach, describe, expect, it, vi } from "vitest";

const STORAGE_KEY = "alanzalon-pos-v2";
async function freshStore() {
  vi.resetModules();
  return import("./pos-store");
}

describe("SAR currency and configurable VAT", () => {
  beforeEach(() => localStorage.clear());

  it("formats SAR amounts and applies 15% Saudi VAT without altering historical PHP orders", async () => {
    let store = await freshStore();
    const coffee = store.seedProducts[0];
    if (!coffee) throw new Error("Missing seed product");
    store.pos.hydrate(); store.pos.openShift("Test Cashier", 100);
    store.pos.add(coffee); store.pos.setOrderType("Dine In");
    const phpOrder = store.pos.checkout("Cash", 200);
    expect(phpOrder.currency).toBe("PHP");
    expect(phpOrder.total).toBe(134.4);

    store.pos.updateSettings({ itemDiscounts: true, currency: "SAR", paymentOptions: ["Cash", "Card", "mada"], vatRate: 0.15 });
    expect(store.peso(120, "SAR")).toBe("SAR 120.00");
    store.pos.add(coffee); store.pos.setOrderType("Take Out");
    const sarOrder = store.pos.checkout("mada", 0);
    expect(sarOrder.currency).toBe("SAR");
    expect(sarOrder.taxRate).toBe(0.15);
    expect(sarOrder.tax).toBeCloseTo(18);
    expect(sarOrder.total).toBe(138);

    store = await freshStore(); store.pos.hydrate();
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    expect(saved.settings.currency).toBe("SAR");
    expect(saved.settings.vatRate).toBe(0.15);
    expect(saved.orders.find((o: { id: string }) => o.id === phpOrder.id).currency).toBe("PHP");
  });
});

describe("special request presets and add-on pricing", () => {
  beforeEach(() => localStorage.clear());

  it("adds admin-configured preset charges to item totals and preserves them through hold, recall, and checkout", async () => {
    let store = await freshStore();
    const coffee = store.seedProducts[0];
    if (!coffee) throw new Error("Missing seed product");
    store.pos.hydrate(); store.pos.openShift("Test Cashier", 100);
    const presets = [
      { id: "less-ice", label: "Less Ice", price: 0 },
      { id: "oat-milk", label: "Oat Milk", price: 5 },
      { id: "extra-shot", label: "Extra Shot", price: 7 },
    ];
    store.pos.updateSettings({ itemDiscounts: true, currency: "SAR", paymentOptions: ["Cash", "Card"], vatRate: 0.15, specialRequests: presets });
    store.pos.add(coffee); store.pos.setQty(coffee.id, 2);
    store.pos.setItemRequest(coffee.id, [presets[0]!, presets[1]!], "Serve warm");
    store.pos.setOrderType("Dine In");
    store.pos.hold();

    const heldId = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}").held[0].id;
    store = await freshStore(); store.pos.hydrate();
    store.pos.recall(heldId);
    const order = store.pos.checkout("Card", 0);
    // (120 + 5) * 2 = 250 subtotal, 15% VAT = 37.50, total = 287.50
    expect(order.subtotal).toBe(250);
    expect(order.tax).toBeCloseTo(37.5);
    expect(order.total).toBe(287.5);
    expect(order.lines[0]?.price).toBe(125);
    expect(order.lines[0]?.addons?.map((a) => a.label)).toEqual(["Less Ice", "Oat Milk"]);
    expect(order.lines[0]?.note).toBe("Serve warm");
  });
});

describe("advance ordering (send to kitchen unpaid) and settlement", () => {
  beforeEach(() => localStorage.clear());

  it("sends unpaid order to KDS, deducts stock once, excludes from sales reports until settled", async () => {
    const { pos, salesForDate, seedProducts } = await freshStore();
    const coffee = seedProducts[0];
    if (!coffee) throw new Error("Missing seed product");
    pos.hydrate(); pos.openShift("Test Cashier", 100); pos.add(coffee);
    expect(() => pos.sendToKitchen()).toThrow("Select an order type");
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}").products[0].stock).toBe(48);

    pos.setOrderType("Dine In"); pos.setPagerNumber("14");
    pos.setItemRequest(coffee.id, [{ id: "oat-milk", label: "Oat Milk", price: 25 }], "Less foam");
    const unpaid = pos.sendToKitchen();
    expect(unpaid.status).toBe("Pending");
    expect(unpaid.paymentStatus).toBe("Unpaid");
    expect(unpaid.total).toBe(162.4); // (120 + 25) * 1.12
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}").products[0].stock).toBe(47);
    expect(salesForDate([unpaid], new Date()).count).toBe(0);
    expect(salesForDate([unpaid], new Date()).net).toBe(0);

    pos.markReady(unpaid.id, "bar");
    expect(() => pos.settleOrder(unpaid.id, "Cash", 100)).toThrow("Insufficient cash tendered");
    const settled = pos.settleOrder(unpaid.id, "Cash", 200);
    expect(settled.paymentStatus).toBe("Paid");
    expect(settled.status).toBe("Done"); // one Mark Ready tap finishes the ticket (no Ready window)
    expect(settled.change).toBe(37.6);
    // Stock was deducted once when sent to kitchen and must not deduct again on settlement.
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}").products[0].stock).toBe(47);
    expect(salesForDate([settled], new Date()).count).toBe(1);
    expect(salesForDate([settled], new Date()).net).toBe(162.4);
    expect(() => pos.settleOrder(unpaid.id, "Card", 0)).toThrow("already paid");
  });
});
import { beforeEach, describe, expect, it, vi } from "vitest";

const STORAGE_KEY = "alanzalon-pos-v2";
async function freshStore() {
  vi.resetModules();
  return import("./pos-store");
}

describe("multi-payment (Cash + Card split)", () => {
  beforeEach(() => localStorage.clear());

  it("splits checkout between Cash and Card, computes cash change, and persists breakdown", async () => {
    let store = await freshStore();
    const coffee = store.seedProducts[0]; // 120 -> with 12% VAT = 134.40
    if (!coffee) throw new Error("Missing seed product");
    store.pos.hydrate(); store.pos.openShift("Test Cashier", 100);
    store.pos.add(coffee);
    store.pos.setOrderType("Dine In");

    const order = store.pos.checkout("Cash + Card", 0, [
      { method: "Cash", amount: 40, tendered: 50 },
      { method: "Card", amount: 94.4 },
    ]);
    expect(order.method).toBe("Cash + Card");
    expect(order.total).toBe(134.4);
    expect(order.tendered).toBe(144.4);
    expect(order.change).toBe(10);
    expect(order.payments).toEqual([
      { method: "Cash", amount: 40, tendered: 50, change: 10 },
      { method: "Card", amount: 94.4, tendered: 94.4, change: 0 },
    ]);

    store = await freshStore();
    store.pos.hydrate();
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}").orders[0];
    expect(saved.payments).toEqual(order.payments);
    expect(saved.change).toBe(10);
  });

  it("rejects mismatched split totals or insufficient cash without deducting stock", async () => {
    const { pos, seedProducts } = await freshStore();
    const coffee = seedProducts[0];
    if (!coffee) throw new Error("Missing seed product");
    pos.hydrate(); pos.openShift("Test Cashier", 100);
    pos.add(coffee);
    pos.setOrderType("Take Out");

    expect(() => pos.checkout("Cash + Card", 0, [
      { method: "Cash", amount: 40, tendered: 40 },
      { method: "Card", amount: 50 },
    ])).toThrow("must equal the order total");

    expect(() => pos.checkout("Cash + Card", 0, [
      { method: "Cash", amount: 40, tendered: 30 },
      { method: "Card", amount: 94.4 },
    ])).toThrow("Insufficient cash tendered");

    expect(() => pos.checkout("Cash + Card", 0, [
      { method: "Cash", amount: 0, tendered: 0 },
      { method: "Card", amount: 134.4 },
    ])).toThrow("greater than 0");

    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    expect(saved.products[0].stock).toBe(48);
    expect(saved.orders).toHaveLength(0);
  });

  it("supports Cash + Card split when settling an unpaid advance order without double-deducting stock", async () => {
    const { pos, seedProducts, paymentsByMethod } = await freshStore();
    const coffee = seedProducts[0];
    if (!coffee) throw new Error("Missing seed product");
    pos.hydrate(); pos.openShift("Test Cashier", 100);
    pos.updateSettings({ itemDiscounts: true, currency: "SAR", paymentOptions: ["Cash", "Card"], vatRate: 0.15 });
    pos.add(coffee); // 120 * 1.15 = 138.00 SAR
    pos.setOrderType("Dine In");

    const unpaid = pos.sendToKitchen();
    expect(unpaid.total).toBe(138);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}").products[0].stock).toBe(47);

    const settled = pos.settleOrder(unpaid.id, "Cash + Card", 0, [
      { method: "Cash", amount: 38, tendered: 50 },
      { method: "Card", amount: 100 },
    ]);
    expect(settled.paymentStatus).toBe("Paid");
    expect(settled.method).toBe("Cash + Card");
    expect(settled.change).toBe(12);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}").products[0].stock).toBe(47);
    expect(paymentsByMethod([settled])).toEqual([
      { method: "Cash", amount: 38 },
      { method: "Card", amount: 100 },
    ]);
  });

  it("aggregates split and legacy single-method payments accurately per method for EOD reports", async () => {
    const { paymentsByMethod, salesForDate } = await freshStore();
    const now = Date.now();
    const legacyCash = {
      id: "legacy-1", number: 101, lines: [{ name: "Americano", qty: 1, price: 100 }],
      subtotal: 100, discount: 0, tax: 15, total: 115, method: "Cash", tendered: 150, change: 35,
      status: "Done" as const, createdAt: now, currency: "SAR" as const,
    };
    const splitOrder = {
      id: "split-1", number: 102, lines: [{ name: "Latte", qty: 1, price: 100 }],
      subtotal: 100, discount: 0, tax: 0, total: 100, method: "Cash + Card", tendered: 110, change: 10,
      payments: [
        { method: "Cash", amount: 40, tendered: 50, change: 10 },
        { method: "Card", amount: 60, tendered: 60, change: 0 },
      ],
      paymentStatus: "Paid" as const, status: "Pending" as const, createdAt: now, currency: "SAR" as const,
    };
    const legacyCard = {
      id: "legacy-2", number: 103, lines: [{ name: "Croissant", qty: 1, price: 50 }],
      subtotal: 50, discount: 0, tax: 0, total: 50, method: "Card", tendered: 50, change: 0,
      status: "Ready" as const, createdAt: now, currency: "SAR" as const,
    };

    const report = salesForDate([legacyCash, splitOrder, legacyCard], new Date(now));
    expect(report.count).toBe(3);
    expect(report.net).toBe(265);
    expect(paymentsByMethod(report.transactions)).toEqual([
      { method: "Cash", amount: 155 }, // 115 legacy cash + 40 split cash (change excluded)
      { method: "Card", amount: 110 }, // 60 split card + 50 legacy card
    ]);
  });
});
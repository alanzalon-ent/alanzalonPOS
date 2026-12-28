import { describe, expect, it } from "vitest";
import { emptyPosState, type State } from "./pos-store";
import { applyReminderClient, reminderMenu } from "./reminder-client";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function stateWithTestData(): State {
  const base = emptyPosState();
  return {
    ...base,
    products: [{ id: "test-product", name: "Test", category: "Retail", price: 1, stock: 5, barcode: "", emoji: "🧪" }],
    orders: [{
      id: "test-order", number: 101, lines: [], subtotal: 0, discount: 0, tax: 0, total: 0,
      method: "Cash", tendered: 0, change: 0, status: "Done", createdAt: 0, currency: "SAR",
    }],
  };
}

describe("Reminder client seed", () => {
  it("has 32 menu items with unique UUID ids and SAR prices", () => {
    expect(reminderMenu).toHaveLength(32);
    expect(new Set(reminderMenu.map((i) => i.id)).size).toBe(32);
    for (const item of reminderMenu) {
      expect(item.id).toMatch(UUID_RE);
      expect(item.price).toBeGreaterThan(0);
      expect(item.nameAr.length).toBeGreaterThan(0);
    }
    const byCategory = reminderMenu.reduce<Record<string, number>>((acc, i) => {
      acc[i.category] = (acc[i.category] ?? 0) + 1;
      return acc;
    }, {});
    expect(byCategory).toEqual({ Coffee: 20, "Non-Coffee": 5, Pastries: 7 });
  });

  it("merges menu + store + SAR/15% settings without touching other data", () => {
    const state = stateWithTestData();
    const seed = applyReminderClient(state);
    expect(seed.products).toHaveLength(33); // 32 menu + existing test product
    expect(seed.products?.some((p) => p.id === "test-product")).toBe(true);
    expect(seed.store?.name).toBe("Reminder Coffee Shop");
    expect(seed.settings?.currency).toBe("SAR");
    expect(seed.settings?.vatRate).toBe(0.15);
    expect(seed.settings?.paymentOptions).toEqual(["Cash", "Card", "mada"]);
  });

  it("is idempotent and preserves current stock on reload", () => {
    const state = stateWithTestData();
    const once = { ...state, ...applyReminderClient(state) } as State;
    const latte = once.products.find((p) => p.name === "Latte")!;
    const sold = { ...once, products: once.products.map((p) => p.id === latte.id ? { ...p, stock: 42 } : p) };
    const twice = applyReminderClient(sold);
    expect(twice.products).toHaveLength(33);
    expect(twice.products?.find((p) => p.id === latte.id)?.stock).toBe(42);
  });
});

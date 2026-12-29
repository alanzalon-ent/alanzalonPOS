import { beforeEach, describe, expect, it, vi } from "vitest";

const STORAGE_KEY = "alanzalon-pos-v2";
async function freshStore() {
  vi.resetModules();
  return import("./pos-store");
}

describe("shift and cash drawer management", () => {
  beforeEach(() => localStorage.clear());

  it("opens a shift, validates inputs, tracks cash/split/unpaid orders and cash movements, and computes expected cash", async () => {
    const { pos, seedProducts, computeShiftSummary } = await freshStore();
    const coffee = seedProducts[0]; // 120
    if (!coffee) throw new Error("Missing seed product");
    pos.hydrate();
    pos.updateSettings({ itemDiscounts: true, currency: "SAR", paymentOptions: ["Cash", "Card"], vatRate: 0.15 });

    expect(() => pos.openShift("   ", 200)).toThrow("Cashier name is required");
    expect(() => pos.openShift("Sara", -10)).toThrow("Opening float must be 0 or higher");

    const shift = pos.openShift("Sara", 200);
    expect(shift.cashierName).toBe("Sara");
    expect(shift.currency).toBe("SAR");
    expect(shift.openingFloat).toBe(200);
    expect(() => pos.openShift("Ali", 100)).toThrow("already open");

    // 1) Single Cash sale: 120 * 1.15 = 138.00 SAR (tendered 200, change 62 -> drawer gains 138)
    pos.add(coffee);
    pos.setOrderType("Dine In");
    const cashOrder = pos.checkout("Cash", 200);
    expect(cashOrder.shiftId).toBe(shift.id);

    // 2) Split Cash + Card sale: 138.00 SAR (Cash 38 tendered 50 change 12, Card 100)
    pos.add(coffee);
    pos.setOrderType("Take Out");
    const splitOrder = pos.checkout("Cash + Card", 0, [
      { method: "Cash", amount: 38, tendered: 50 },
      { method: "Card", amount: 100 },
    ]);
    expect(splitOrder.shiftId).toBe(shift.id);

    // 3) Advance unpaid order: excluded from shift cash/sales until settled
    pos.add(coffee);
    pos.setOrderType("Dine In");
    const unpaid = pos.sendToKitchen();
    expect(unpaid.paymentStatus).toBe("Unpaid");

    // 4) Cash In (+50 change fund) & Cash Out (-25 ice purchase)
    expect(() => pos.recordCashMovement("in", 0, "Change")).toThrow("greater than 0");
    expect(() => pos.recordCashMovement("out", 25, "   ")).toThrow("Enter a reason");
    pos.recordCashMovement("in", 50, "Extra change fund");
    pos.recordCashMovement("out", 25, "Ice purchase");

    const savedBeforeSettle = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    const summaryBeforeSettle = computeShiftSummary(savedBeforeSettle.activeShift, savedBeforeSettle.orders);
    expect(summaryBeforeSettle.orderCount).toBe(2);
    expect(summaryBeforeSettle.cashSales).toBe(176); // 138 + 38
    expect(summaryBeforeSettle.nonCashSales).toBe(100);
    expect(summaryBeforeSettle.cashIn).toBe(50);
    expect(summaryBeforeSettle.cashOut).toBe(25);
    // Expected cash = 200 float + 176 cash sales + 50 cash in - 25 cash out = 401
    expect(summaryBeforeSettle.expectedCash).toBe(401);

    // 5) Settle unpaid order with Card (138 SAR) during same shift
    const settled = pos.settleOrder(unpaid.id, "Card", 138);
    expect(settled.shiftId).toBe(shift.id);

    const savedAfterSettle = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    const summaryAfterSettle = computeShiftSummary(savedAfterSettle.activeShift, savedAfterSettle.orders);
    expect(summaryAfterSettle.orderCount).toBe(3);
    expect(summaryAfterSettle.cashSales).toBe(176);
    expect(summaryAfterSettle.nonCashSales).toBe(238); // 100 + 138
    expect(summaryAfterSettle.totalSales).toBe(414);
    expect(summaryAfterSettle.expectedCash).toBe(401);
  });

  it("closes shifts with exact, over, and short discrepancy calculations and persists shift history", async () => {
    let store = await freshStore();
    store.pos.hydrate();
    store.pos.updateSettings({ itemDiscounts: true, currency: "SAR", paymentOptions: ["Cash", "Card"], vatRate: 0.15 });

    // Exact shift: float 100, counted 100 -> discrepancy 0
    store.pos.openShift("Nora", 100);
    expect(() => store.pos.closeShift(-5)).toThrow("0 or higher");
    const exactClosed = store.pos.closeShift(100);
    expect(exactClosed.discrepancy).toBe(0);
    expect(exactClosed.summary?.expectedCash).toBe(100);

    // Over shift: float 150, cash in 50 -> expected 200, counted 215.50 -> +15.50
    store.pos.openShift("Fahad", 150);
    store.pos.recordCashMovement("in", 50, "Coins");
    const overClosed = store.pos.closeShift(215.5);
    expect(overClosed.discrepancy).toBe(15.5);

    // Short shift: float 200, cash out 30 -> expected 170, counted 160 -> -10
    store.pos.openShift("Mona", 200);
    store.pos.recordCashMovement("out", 30, "Supplies");
    const shortClosed = store.pos.closeShift(160);
    expect(shortClosed.discrepancy).toBe(-10);

    // Reload and verify persistence
    store = await freshStore();
    store.pos.hydrate();
    const persisted = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    expect(persisted.activeShift).toBeNull();
    expect(persisted.shifts).toHaveLength(3);
    expect(persisted.shifts[0].cashierName).toBe("Mona");
    expect(persisted.shifts[0].discrepancy).toBe(-10);
    expect(persisted.shifts[1].discrepancy).toBe(15.5);
    expect(persisted.shifts[2].discrepancy).toBe(0);
  });

  it("hydrates legacy localStorage without shift fields safely", async () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      products: [],
      orders: [],
      store: { name: "Legacy Cafe", owner: "", logo: "", address: "", contact: "", instagram: "" },
      settings: { itemDiscounts: true, currency: "SAR", paymentOptions: ["Cash", "Card"] },
    }));
    const { pos } = await freshStore();
    pos.hydrate();
    const opened = pos.openShift("Tariq", 0);
    expect(opened.openingFloat).toBe(0);
    expect(opened.currency).toBe("SAR");
  });
  it("blocks orders until a shift is opened with opening cash, and closing re-blocks", async () => {
    const { pos, seedProducts, computeShiftSummary } = await freshStore();
    const coffee = seedProducts[0];
    if (!coffee) throw new Error("Missing seed product");
    pos.hydrate();
    pos.updateSettings({ itemDiscounts: true, currency: "SAR", paymentOptions: ["Cash", "Card"], vatRate: 0.15 });
    pos.add(coffee);
    pos.setOrderType("Dine In");

    // No open shift: paid checkout and advance (unpaid) orders are blocked.
    expect(() => pos.checkout("Cash", 200)).toThrow("Open a shift before taking orders");
    expect(() => pos.sendToKitchen()).toThrow("Open a shift before taking orders");

    // Opening records the counted opening cash (0 allowed when entered).
    const shift = pos.openShift("Sara", 250);
    expect(shift.openingFloat).toBe(250);
    const unpaid = pos.sendToKitchen();
    expect(unpaid.shiftId).toBe(shift.id);
    pos.add(coffee);
    pos.setOrderType("Dine In");
    const paid = pos.checkout("Cash", 200);
    expect(paid.shiftId).toBe(shift.id);
    // Expected drawer cash includes the opening amount: 250 + 138 cash sale.
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    expect(computeShiftSummary(saved.activeShift, saved.orders).expectedCash).toBe(388);

    // Closing the shift re-blocks ordering and settling.
    pos.closeShift(388);
    pos.add(coffee);
    pos.setOrderType("Dine In");
    expect(() => pos.checkout("Cash", 200)).toThrow("Open a shift before taking orders");
    expect(() => pos.sendToKitchen()).toThrow("Open a shift before taking orders");
    expect(() => pos.settleOrder(unpaid.id, "Cash", 200)).toThrow("Open a shift before taking orders");

    // A new shift with an explicitly entered 0 opening amount unblocks.
    const reopened = pos.openShift("Sara", 0);
    expect(reopened.openingFloat).toBe(0);
    expect(pos.settleOrder(unpaid.id, "Cash", 200).shiftId).toBe(reopened.id);
  });

});
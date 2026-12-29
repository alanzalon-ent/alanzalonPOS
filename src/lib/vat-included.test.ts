import { describe, expect, it } from "vitest";
import {
  computeTotals, orderNetSubtotal, pos, salesForDate, seedProducts,
  type CartLine, type Order,
} from "./pos-store";
import { computeShiftSummary, type Shift } from "./shift";
import { orderToCloud, settingsToCloud, cloudRowsToSnapshot } from "./cloud-pos-data";

const product = seedProducts[0];
if (!product) throw new Error("Missing test product");
// 3 items totaling SAR 63 menu price, like the owner's example.
const cart63: CartLine[] = [{ product: { ...product, price: 21 }, qty: 3 }];

describe("VAT excluded (default, legacy behavior)", () => {
  it("adds 15% VAT on top: 63.00 + 9.45 = 72.45", () => {
    const t = computeTotals(cart63, false, 0.15, false);
    expect(t.subtotal).toBe(63);
    expect(t.tax).toBeCloseTo(9.45, 2);
    expect(t.total).toBe(72.45);
    expect(t.net).toBe(63);
  });
  it("default parameter is excluded", () => {
    expect(computeTotals(cart63, false, 0.15).total).toBe(72.45);
  });
  it("discount applies before VAT", () => {
    const t = computeTotals(cart63, true, 0.15, false);
    expect(t.discount).toBeCloseTo(12.6, 2);
    expect(t.tax).toBeCloseTo(7.56, 2);
    expect(t.total).toBe(57.96);
  });
});

describe("VAT included (menu price is final)", () => {
  it("total stays 63.00 and VAT portion is extracted", () => {
    const t = computeTotals(cart63, false, 0.15, true);
    expect(t.total).toBe(63);
    expect(t.tax).toBe(8.22); // 63 - 63/1.15 = 8.217...
    expect(t.net).toBe(54.78);
    expect(t.net + t.tax).toBe(t.total);
  });
  it("discount reduces the VAT-inclusive amount, then VAT is extracted", () => {
    const t = computeTotals(cart63, true, 0.15, true);
    expect(t.discount).toBeCloseTo(12.6, 2);
    expect(t.total).toBe(50.4);
    expect(t.tax).toBe(6.57); // 50.40 - 50.40/1.15
    expect(t.net + t.tax).toBe(t.total);
  });
  it("zero configured VAT rate means no VAT portion in either mode", () => {
    expect(computeTotals(cart63, false, 0, true)).toMatchObject({ tax: 0, total: 63 });
    expect(computeTotals(cart63, false, 0, false)).toMatchObject({ tax: 0, total: 63 });
  });
});

describe("checkout records the VAT mode on the order", () => {
  it("included mode + split payment sums to the menu total", () => {
    pos.openShift("Test Cashier", 100);
    pos.updateSettings({ itemDiscounts: true, currency: "SAR", paymentOptions: ["Cash", "Card"], vatRate: 0.15, vatIncluded: true });
    pos.clear(); pos.setOrderType("Dine In");
    pos.add({ ...product, price: 21, stock: 10 });
    pos.setQty(product.id, 3);
    const order = pos.checkout("Cash + Card", 0, [
      { method: "Cash", amount: 30, tendered: 50 },
      { method: "Card", amount: 33 },
    ]);
    expect(order.total).toBe(63);
    expect(order.tax).toBe(8.22);
    expect(order.taxRate).toBe(0.15);
    expect(order.taxIncluded).toBe(true);
    expect(order.payments?.reduce((s, p) => s + p.amount, 0)).toBe(63);
    expect(order.change).toBe(20);
    // Cloud payload carries the mode.
    expect(orderToCloud(order)["tax_included"]).toBe(true);
  });
  it("excluded mode records taxIncluded=false and adds VAT on top", () => {
    pos.updateSettings({ itemDiscounts: true, currency: "SAR", paymentOptions: ["Cash", "Card"], vatRate: 0.15, vatIncluded: false });
    pos.clear(); pos.setOrderType("Dine In");
    pos.add({ ...product, price: 21, stock: 10 });
    pos.setQty(product.id, 3);
    const order = pos.checkout("Card", 0);
    expect(order.total).toBe(72.45);
    expect(order.taxIncluded).toBe(false);
  });
});

describe("reports do not double-count included VAT", () => {
  const included: Order = {
    id: "inc", number: 201, lines: [{ name: "Coffee", qty: 3, price: 21 }],
    subtotal: 63, discount: 0, tax: 8.22, taxRate: 0.15, taxIncluded: true, total: 63,
    method: "Card", tendered: 63, change: 0, paymentStatus: "Paid", status: "Done",
    createdAt: new Date(2026, 11, 29, 12).getTime(), currency: "SAR", shiftId: "s1",
  };
  it("net subtotal strips included VAT; legacy orders unchanged", () => {
    expect(orderNetSubtotal(included)).toBe(54.78);
    const { taxIncluded: _legacy, ...legacyOrder } = included;
    expect(orderNetSubtotal(legacyOrder)).toBe(63);
    expect(orderNetSubtotal({ ...included, taxIncluded: false })).toBe(63);
  });
  it("daily gross is pre-tax, collected is the final total", () => {
    const report = salesForDate([included], new Date(2026, 11, 29));
    expect(report.gross).toBe(54.78);
    expect(report.net).toBe(63);
  });
  it("shift gross/totalTax/collected stay consistent", () => {
    const shift: Shift = {
      id: "s1", cashierName: "Ejay", currency: "SAR",
      openedAt: new Date(2026, 11, 29, 9).getTime(), openingFloat: 100, movements: [],
    };
    const summary = computeShiftSummary(shift, [included]);
    expect(summary.grossSales).toBe(54.78);
    expect(summary.totalTax).toBe(8.22);
    expect(summary.totalSales).toBe(63);
  });
});

describe("cloud settings round-trip", () => {
  it("settingsToCloud sends vat_included; snapshot reads it back", () => {
    const state = {
      settings: { itemDiscounts: true, currency: "SAR" as const, paymentOptions: ["Cash"], vatRate: 0.15, vatIncluded: true, specialRequests: [] },
      store: { name: "Reminder", owner: "", logo: "", address: "", contact: "", instagram: "" },
    };
    expect(settingsToCloud(state)["vat_included"]).toBe(true);
    const snapshot = cloudRowsToSnapshot({
      business: { id: "b", name: "Reminder", currency: "SAR" } as never,
      settings: {
        business_id: "b", vat_rate: 15, vat_included: true, item_discounts: true,
        payment_options: ["Cash"], special_requests: [], store_details: {}, currency: "SAR",
        updated_at: new Date().toISOString(),
      } as never,
      products: [], orders: [], shifts: [], movements: [], revision: 1, userId: "u",
    });
    expect(snapshot.settings?.vatIncluded).toBe(true);
    expect(snapshot.settings?.vatRate).toBe(0.15);
  });
});

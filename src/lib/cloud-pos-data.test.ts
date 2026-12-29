import { describe, expect, it } from "vitest";
import { cloudRowsToSnapshot, type CloudSnapshotInput } from "./cloud-pos-data";

function input(): CloudSnapshotInput {
  return {
    business: { name: "Test cafe", currency: "SAR" } as CloudSnapshotInput["business"],
    settings: null,
    products: [],
    orders: [{
      id: "order-1", order_number: 101, lines: [{ name: "Coffee", qty: 1, price: 10 }],
      subtotal: 10, discount: 0, tax: 1.5, tax_rate: 0.15, tax_included: false, total: 11.5,
      currency: "SAR", payment_status: "Unpaid", paid_at: null,
      business_id: "business-1", created_by: "user-1", change: 0, tendered: 0,
      method: null, order_type: null, pager_number: null, payments: null,
      shift_id: null, status: "Pending", bar_done_at: null, kitchen_done_at: null, station_done: {},
      created_at: "2026-12-12T18:00:00Z",
    }],
    shifts: [{
      id: "shift-1", cashier_user_id: "user-1", cashier_name: "Cashier", currency: "SAR",
      opening_float: 100, opened_at: "2026-12-12T17:00:00Z", closed_at: null,
      counted_cash: null, discrepancy: null, summary: null,
    } as CloudSnapshotInput["shifts"][number]],
    movements: [], revision: 0, userId: "user-1",
  };
}

describe("Cloud snapshot optional fields", () => {
  it("omits absent timestamps and keeps a defined preset list without settings", () => {
    const snapshot = cloudRowsToSnapshot(input());
    expect(snapshot.orders?.[0]).not.toHaveProperty("paidAt");
    expect(snapshot.activeShift).not.toHaveProperty("closedAt");
    expect(snapshot.orders?.[0]?.lines).toEqual([{ name: "Coffee", qty: 1, price: 10 }]);
    expect(snapshot.store?.name).toBe("Test cafe");
    expect(snapshot.settings?.specialRequests).toEqual([]);
    expect(Number.isFinite(snapshot.settings?.vatRate)).toBe(true);
    // No settings row (pre-migration) => Bar/Kitchen station defaults.
    expect(snapshot.settings?.stations?.map((s) => s.id)).toEqual(["bar", "kitchen"]);
  });

  it("retains present paid and closed timestamps", () => {
    const rows = input();
    const order = rows.orders[0];
    const shift = rows.shifts[0];
    if (!order || !shift) throw new Error("Missing fixture");
    order.paid_at = "2026-12-12T18:05:00Z";
    shift.closed_at = "2026-12-12T18:10:00Z";
    const snapshot = cloudRowsToSnapshot(rows);
    expect(snapshot.orders?.[0]?.paidAt).toBe(Date.parse(order.paid_at));
    expect(snapshot.shifts?.[0]?.closedAt).toBe(Date.parse(shift.closed_at));
    expect(snapshot.activeShift).toBeNull();
  });
  it("normalizes legacy Preparing orders to Pending", () => {
    const rows = input();
    const order = rows.orders[0];
    if (!order) throw new Error("Missing fixture");
    order.status = "Preparing";
    expect(cloudRowsToSnapshot(rows).orders?.[0]?.status).toBe("Pending");
  });
});

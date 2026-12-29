import { describe, expect, it } from "vitest";
import {
  buildLocalSnapshot,
  generatePairingCode,
  isValidPairingCode,
  mergeLocalSnapshot,
  parseLocalEndpoint,
  type LocalStationAction,
} from "./local-transport";
import { emptyPosState, type Order, type State } from "./pos-store";

const order = (patch: Partial<Order> = {}): Order => ({
  id: "order-1",
  number: 101,
  lines: [{ name: "Latte", qty: 1, price: 17, productId: "p1", category: "Coffee" }],
  orderType: "Dine In",
  subtotal: 17, discount: 0, tax: 0, total: 17,
  method: "Cash", tendered: 17, change: 0,
  paymentStatus: "Paid", status: "Pending",
  createdAt: Date.now(), currency: "SAR",
  ...patch,
});

const stateWith = (orders: Order[]): State => ({
  ...emptyPosState(),
  products: [{ id: "p1", name: "Latte", category: "Coffee", price: 17, stock: 10, barcode: "", emoji: "☕" }],
  orders,
  nextNumber: 102,
});

const action = (patch: Partial<LocalStationAction> = {}): LocalStationAction => ({
  id: "action-1",
  type: "markReady",
  orderId: "order-1",
  stationId: "bar",
  at: 1_000,
  businessId: "biz-1",
  ...patch,
});

describe("local endpoint + pairing code", () => {
  it("parses IP with and without port", () => {
    expect(parseLocalEndpoint("192.168.1.50")).toEqual({ host: "192.168.1.50", port: 8787 });
    expect(parseLocalEndpoint(" http://192.168.1.50:8787/ ")).toEqual({ host: "192.168.1.50", port: 8787 });
    expect(parseLocalEndpoint("not an ip")).toBeNull();
    expect(parseLocalEndpoint("192.168.1.50:99999")).toBeNull();
  });

  it("generates 6-digit pairing codes", () => {
    expect(generatePairingCode(() => 0)).toBe("000000");
    expect(generatePairingCode(() => 0.1234567)).toBe("123456");
    expect(isValidPairingCode("123456")).toBe(true);
    expect(isValidPairingCode("12345")).toBe(false);
  });
});

describe("buildLocalSnapshot", () => {
  it("keeps pending orders from any day and today's finished, drops older finished", () => {
    const now = new Date("2026-12-29T12:00:00").getTime();
    const old = new Date("2026-12-20T12:00:00").getTime();
    const snapshot = buildLocalSnapshot(stateWith([
      order({ id: "pending-old", createdAt: old }),
      order({ id: "done-today", status: "Done", createdAt: now }),
      order({ id: "done-old", status: "Done", createdAt: old }),
    ]), "biz-1", [], now);
    expect(snapshot.orders.map((o) => o.id).sort()).toEqual(["done-today", "pending-old"]);
  });
});

describe("mergeLocalSnapshot", () => {
  it("snapshot wins for known orders; local-only orders survive (no duplicates)", () => {
    const current = stateWith([order(), order({ id: "local-only", number: 102 })]);
    const snapshot = buildLocalSnapshot(
      stateWith([order({ stationDone: { bar: 500 }, barDoneAt: 500, status: "Done" })]),
      "biz-1", [],
    );
    const { patch } = mergeLocalSnapshot(current, snapshot, []);
    expect(patch.orders).toHaveLength(2);
    expect(patch.orders?.find((o) => o.id === "order-1")?.status).toBe("Done");
    expect(patch.orders?.some((o) => o.id === "local-only")).toBe(true);
  });

  it("re-applies unacknowledged Mark Ready so the ticket does not bounce back", () => {
    const current = stateWith([order({ stationDone: { bar: 1_000 }, barDoneAt: 1_000, status: "Done" })]);
    const snapshot = buildLocalSnapshot(stateWith([order()]), "biz-1", []);
    const { patch, remainingPending } = mergeLocalSnapshot(current, snapshot, [action()]);
    expect(patch.orders?.[0]?.stationDone?.["bar"]).toBe(1_000);
    expect(patch.orders?.[0]?.status).toBe("Done");
    expect(remainingPending).toHaveLength(1);
  });

  it("clears pending actions the Cashier acknowledged", () => {
    const current = stateWith([order()]);
    const snapshot = buildLocalSnapshot(
      stateWith([order({ stationDone: { bar: 1_000 }, barDoneAt: 1_000, status: "Done" })]),
      "biz-1", ["action-1"],
    );
    const { remainingPending } = mergeLocalSnapshot(current, snapshot, [action()]);
    expect(remainingPending).toHaveLength(0);
  });

  it("Recall in snapshot does not resurrect; pending Recall reopens locally", () => {
    const doneOrder = order({ stationDone: { bar: 500 }, barDoneAt: 500, status: "Done" });
    const current = stateWith([doneOrder]);
    const recalled = buildLocalSnapshot(stateWith([order()]), "biz-1", []);
    const merged = mergeLocalSnapshot(current, recalled, []);
    expect(merged.patch.orders?.[0]?.status).toBe("Pending");
    expect(merged.patch.orders?.[0]?.stationDone?.["bar"]).toBeUndefined();

    const pendingRecall = mergeLocalSnapshot(
      current,
      buildLocalSnapshot(stateWith([doneOrder]), "biz-1", []),
      [action({ type: "recall" })],
    );
    expect(pendingRecall.patch.orders?.[0]?.status).toBe("Pending");
    expect(pendingRecall.patch.orders?.[0]?.stationDone?.["bar"]).toBeUndefined();
  });

  it("includes cart only for the Customer display", () => {
    const cashier = stateWith([]);
    cashier.cart = [{ product: cashier.products[0]!, qty: 2 }];
    const snapshot = buildLocalSnapshot(cashier, "biz-1", []);
    expect(mergeLocalSnapshot(stateWith([]), snapshot, []).patch.cart).toBeUndefined();
    expect(mergeLocalSnapshot(stateWith([]), snapshot, [], { includeCart: true }).patch.cart)
      .toHaveLength(1);
  });
});

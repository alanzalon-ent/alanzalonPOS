import { beforeEach, describe, expect, it, vi } from "vitest";
import { assertCloudChangeAllowed, orderToCloud } from "./cloud-pos-data";
import { stationHistory, stationRail } from "./device";
import type { Order, State } from "./pos-store";

async function freshStore() {
  vi.resetModules();
  return import("./pos-store");
}

const now = new Date("2026-12-29T10:00:00").getTime();
const minute = 60000;

function makeOrder(partial: Partial<Order>): Order {
  return {
    id: crypto.randomUUID(),
    number: 104,
    lines: [{ name: "Latte", qty: 2, price: 17, category: "Coffee" }],
    orderType: "Dine In",
    subtotal: 34,
    discount: 0,
    tax: 5.1,
    total: 39.1,
    method: "Cash",
    tendered: 40,
    change: 0.9,
    paymentStatus: "Paid",
    status: "Pending",
    createdAt: now - 5 * minute,
    currency: "SAR",
    ...partial,
  };
}

const mixed = () =>
  makeOrder({
    lines: [
      { name: "Latte", qty: 2, price: 17, category: "Coffee" },
      { name: "Pecan Pie", qty: 1, price: 25, category: "Pastries" },
    ],
  });

describe("station rail + History/Recall", () => {
  beforeEach(() => localStorage.clear());

  it("rail is oldest-first and excludes tickets finished on that station", async () => {
    const store = await freshStore();
    const older = makeOrder({ number: 104, createdAt: now - 12 * minute });
    const newer = makeOrder({ number: 105, createdAt: now - 2 * minute });
    const finished = makeOrder({
      number: 103,
      createdAt: now - 20 * minute,
      barDoneAt: now - minute,
      status: "Done",
    });
    const rail = stationRail([newer, finished, older], store.seedProducts, "bar");
    expect(rail.map((e) => e.order.number)).toEqual([104, 105]);
  });

  it("Mark Ready finishes only that station on a mixed order; Done when both finish", async () => {
    const store = await freshStore();
    const order = mixed();
    store.replacePosState({ orders: [order], products: store.seedProducts });

    store.pos.markReady(order.id, "bar", now);
    let saved = store.getPosState().orders[0];
    expect(saved?.barDoneAt).toBe(now);
    expect(saved?.kitchenDoneAt).toBeUndefined();
    expect(saved?.status).toBe("Pending");
    // Gone from Bar rail, still on Kitchen rail, in Bar History only.
    expect(stationRail(store.getPosState().orders, store.seedProducts, "bar")).toHaveLength(0);
    expect(stationRail(store.getPosState().orders, store.seedProducts, "kitchen")).toHaveLength(1);
    expect(stationHistory(store.getPosState().orders, store.seedProducts, "bar", now)).toHaveLength(
      1,
    );
    expect(
      stationHistory(store.getPosState().orders, store.seedProducts, "kitchen", now),
    ).toHaveLength(0);

    store.pos.markReady(order.id, "kitchen", now + minute);
    saved = store.getPosState().orders[0];
    expect(saved?.status).toBe("Done");
    expect(stationRail(store.getPosState().orders, store.seedProducts, "all")).toHaveLength(0);
    const history = stationHistory(
      store.getPosState().orders,
      store.seedProducts,
      "all",
      now + minute,
    );
    expect(history[0]?.finishedAt).toBe(now + minute);
  });

  it("Recall returns the ticket to that station's rail only", async () => {
    const store = await freshStore();
    const order = mixed();
    store.replacePosState({ orders: [order], products: store.seedProducts });
    store.pos.markReady(order.id, "bar", now);
    store.pos.markReady(order.id, "kitchen", now);
    expect(store.getPosState().orders[0]?.status).toBe("Done");

    store.pos.recallStationTicket(order.id, "bar");
    const saved = store.getPosState().orders[0];
    expect(saved?.barDoneAt).toBeUndefined();
    expect(saved?.kitchenDoneAt).toBe(now);
    expect(saved?.status).toBe("Pending");
    expect(stationRail(store.getPosState().orders, store.seedProducts, "bar")).toHaveLength(1);
    expect(stationRail(store.getPosState().orders, store.seedProducts, "kitchen")).toHaveLength(0);
    expect(stationHistory(store.getPosState().orders, store.seedProducts, "bar", now)).toHaveLength(
      0,
    );
  });

  it("history shows today's finished tickets newest first, with station-filtered lines", async () => {
    const store = await freshStore();
    const early = makeOrder({ number: 101, barDoneAt: now - 60 * minute, status: "Done" });
    const late = {
      ...mixed(),
      number: 102,
      barDoneAt: now - 10 * minute,
      kitchenDoneAt: now - 9 * minute,
      status: "Done" as const,
    };
    const yesterday = makeOrder({
      number: 100,
      createdAt: now - 26 * 60 * minute,
      barDoneAt: now - 25 * 60 * minute,
      status: "Done",
    });
    const history = stationHistory([early, yesterday, late], store.seedProducts, "bar", now);
    expect(history.map((e) => e.order.number)).toEqual([102, 101]);
    expect(history[0]?.lines.map((l) => l.name)).toEqual(["Latte"]);
  });

  it("legacy Done orders appear in History and Recall reopens one station only", async () => {
    const store = await freshStore();
    const legacy = { ...mixed(), status: "Done" as const, paidAt: now - 30 * minute };
    store.replacePosState({ orders: [legacy], products: store.seedProducts });
    expect(stationHistory(store.getPosState().orders, store.seedProducts, "bar", now)).toHaveLength(
      1,
    );
    expect(stationRail(store.getPosState().orders, store.seedProducts, "bar")).toHaveLength(0);

    store.pos.recallStationTicket(legacy.id, "kitchen");
    const saved = store.getPosState().orders[0];
    expect(saved?.kitchenDoneAt).toBeUndefined();
    expect(saved?.barDoneAt).toBe(now - 30 * minute);
    expect(saved?.status).toBe("Pending");
  });

  it("Active Orders Mark Ready finishes every station, including retail-only", async () => {
    const store = await freshStore();
    const retail = makeOrder({
      lines: [{ name: "Tumbler", qty: 1, price: 59, category: "Retail" }],
    });
    store.replacePosState({ orders: [retail], products: store.seedProducts });
    expect(stationRail(store.getPosState().orders, store.seedProducts, "all")).toHaveLength(1);
    store.pos.markReady(retail.id, "all", now);
    expect(store.getPosState().orders[0]?.status).toBe("Done");
    expect(stationHistory(store.getPosState().orders, store.seedProducts, "all", now)).toHaveLength(
      1,
    );
  });

  it("syncs station timestamps and lets baristas change only preparation fields", async () => {
    const store = await freshStore();
    const order = { ...mixed(), barDoneAt: now };
    const cloud = orderToCloud(order);
    expect(cloud["bar_done_at"]).toBe(new Date(now).toISOString());
    expect(cloud["kitchen_done_at"]).toBeNull();

    const base = store.emptyPosState();
    const previous: State = { ...base, orders: [mixed()] };
    const next: State = { ...base, orders: [{ ...previous.orders[0]!, barDoneAt: now }] };
    expect(() => assertCloudChangeAllowed("barista", previous, next)).not.toThrow();
    const tampered: State = {
      ...base,
      orders: [{ ...previous.orders[0]!, barDoneAt: now, total: 1 }],
    };
    expect(() => assertCloudChangeAllowed("barista", previous, tampered)).toThrow(
      "preparation status only",
    );
  });
});

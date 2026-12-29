import { beforeEach, describe, expect, it, vi } from "vitest";
import { orderToCloud, settingsToCloud } from "./cloud-pos-data";
import { stationHistory, stationLines, stationRail } from "./device";
import type { Order, Product, StationConfig } from "./pos-store";

async function freshStore() {
  vi.resetModules();
  return import("./pos-store");
}

const now = new Date("2026-12-29T10:00:00").getTime();
const minute = 60000;

const products: Product[] = [
  { id: "p1", name: "Latte", category: "Coffee", price: 17, stock: 10, barcode: "", emoji: "☕" },
  { id: "p2", name: "Pecan Pie", category: "Pastries", price: 25, stock: 10, barcode: "", emoji: "🥧" },
  { id: "p3", name: "Club Sandwich", category: "Meals", price: 21, stock: 10, barcode: "", emoji: "🥪" },
  { id: "p4", name: "Tumbler", category: "Retail", price: 59, stock: 10, barcode: "", emoji: "🥤" },
];

const threeStations: StationConfig[] = [
  { id: "bar", name: "Bar", categories: ["Coffee", "Non-Coffee"], productIds: [], excludedProductIds: [] },
  { id: "dessert", name: "Dessert", categories: ["Pastries"], productIds: [], excludedProductIds: [] },
  { id: "grill", name: "Grill", categories: ["Meals"], productIds: ["p4"], excludedProductIds: [] },
];

function makeOrder(partial: Partial<Order> = {}): Order {
  return {
    id: crypto.randomUUID(),
    number: 104,
    lines: [
      { name: "Latte", qty: 1, price: 17, productId: "p1", category: "Coffee" },
      { name: "Pecan Pie", qty: 1, price: 25, productId: "p2", category: "Pastries" },
      { name: "Club Sandwich", qty: 1, price: 21, productId: "p3", category: "Meals" },
    ],
    orderType: "Dine In",
    subtotal: 63, discount: 0, tax: 9.45, total: 72.45,
    method: "Cash", tendered: 100, change: 27.55, paymentStatus: "Paid",
    status: "Pending", createdAt: now - 5 * minute, currency: "SAR",
    ...partial,
  };
}

describe("client-configured stations", () => {
  beforeEach(() => localStorage.clear());

  it("defaults are Bar (drinks) and Kitchen (pastry/food); explicit [] stays empty", async () => {
    const store = await freshStore();
    expect(store.getStations({}).map((s) => s.id)).toEqual(["bar", "kitchen"]);
    expect(store.getStations({ stations: [] })).toEqual([]);
    expect(store.normalizeStations("nope")).toBeUndefined();
    expect(store.normalizeStations([{ id: "x", name: " X ", categories: ["Meals", "Bogus"] }]))
      .toEqual([{ id: "x", name: "X", categories: ["Meals"], productIds: [], excludedProductIds: [] }]);
  });

  it("station CRUD through the store", async () => {
    const store = await freshStore();
    const grill = store.pos.addStation("  Grill ");
    expect(grill?.name).toBe("Grill");
    expect(store.pos.addStation("   ")).toBeNull();
    store.pos.updateStation(grill!.id, { categories: ["Meals"], productIds: ["p4"] });
    let stations = store.getStations(store.getPosState().settings);
    expect(stations.map((s) => s.name)).toEqual(["Bar", "Kitchen", "Grill"]);
    expect(stations[2]).toMatchObject({ categories: ["Meals"], productIds: ["p4"] });
    store.pos.deleteStation("kitchen");
    stations = store.getStations(store.getPosState().settings);
    expect(stations.map((s) => s.id)).toEqual(["bar", grill!.id]);
  });

  it("filters lines by category, product include, and product exclude", async () => {
    const order = makeOrder({
      lines: [...makeOrder().lines, { name: "Tumbler", qty: 1, price: 59, productId: "p4", category: "Retail" }],
    });
    // Retail tumbler is explicitly included on Grill.
    expect(stationLines(order, products, "grill", threeStations).map((l) => l.name))
      .toEqual(["Club Sandwich", "Tumbler"]);
    expect(stationLines(order, products, "dessert", threeStations).map((l) => l.name))
      .toEqual(["Pecan Pie"]);
    const noLatte: StationConfig[] = [
      { ...threeStations[0]!, excludedProductIds: ["p1"] },
      ...threeStations.slice(1),
    ];
    expect(stationLines(order, products, "bar", noLatte)).toEqual([]);
  });

  it("per-station completion across three stations; Done only when all finish", async () => {
    const store = await freshStore();
    const order = makeOrder();
    store.replacePosState({
      orders: [order],
      products,
      settings: { ...store.emptyPosState().settings, stations: threeStations },
    });
    store.pos.markReady(order.id, "bar", now);
    store.pos.markReady(order.id, "dessert", now + minute);
    let saved = store.getPosState().orders[0];
    expect(saved?.status).toBe("Pending");
    expect(saved?.stationDone).toEqual({ bar: now, dessert: now + minute });
    expect(stationRail(store.getPosState().orders, products, "grill", threeStations)).toHaveLength(1);
    expect(stationHistory(store.getPosState().orders, products, "bar", now + minute, threeStations)).toHaveLength(1);

    store.pos.markReady(order.id, "grill", now + 2 * minute);
    saved = store.getPosState().orders[0];
    expect(saved?.status).toBe("Done");
    expect(stationRail(store.getPosState().orders, products, "all", threeStations)).toHaveLength(0);

    // Recall reopens only that station.
    store.pos.recallStationTicket(order.id, "dessert");
    saved = store.getPosState().orders[0];
    expect(saved?.status).toBe("Pending");
    expect(saved?.stationDone).toEqual({ bar: now, grill: now + 2 * minute });
    expect(stationRail(store.getPosState().orders, products, "dessert", threeStations)).toHaveLength(1);
  });

  it("legacy bar/kitchen timestamps map into the completion map and sync", async () => {
    const store = await freshStore();
    const legacy = makeOrder({ barDoneAt: now, kitchenDoneAt: now + minute, status: "Done" });
    expect(store.normalizeStationDone(legacy)).toEqual({ bar: now, kitchen: now + minute });
    const cloud = orderToCloud(legacy);
    expect(cloud["station_done"]).toEqual({
      bar: new Date(now).toISOString(),
      kitchen: new Date(now + minute).toISOString(),
    });
    expect(cloud["bar_done_at"]).toBe(new Date(now).toISOString());
    // Settings sync carries the station config.
    const settings = settingsToCloud({
      settings: { ...store.emptyPosState().settings, stations: threeStations },
      store: store.emptyPosState().store,
    });
    expect(settings["stations"]).toEqual(threeStations);
  });

  it("unassigned lines show only in Active Orders and do not block Done", async () => {
    const store = await freshStore();
    const retailOnly = makeOrder({
      lines: [{ name: "Tumbler", qty: 1, price: 59, productId: "p4", category: "Retail" }],
    });
    const defaults = store.defaultStations();
    expect(stationRail([retailOnly], products, "bar", defaults)).toHaveLength(0);
    expect(stationRail([retailOnly], products, "all", defaults)).toHaveLength(1);
    store.replacePosState({ orders: [retailOnly], products });
    store.pos.markReady(retailOnly.id, "all", now);
    expect(store.getPosState().orders[0]?.status).toBe("Done");
    expect(stationHistory(store.getPosState().orders, products, "all", now, defaults)).toHaveLength(1);
    store.pos.recallStationTicket(retailOnly.id, "all");
    expect(store.getPosState().orders[0]?.status).toBe("Pending");
    expect(stationRail(store.getPosState().orders, products, "all", defaults)).toHaveLength(1);
  });
});

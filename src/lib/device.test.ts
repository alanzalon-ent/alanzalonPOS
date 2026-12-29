import { describe, expect, it } from "vitest";
import { allowedDevices, deviceAllowsPath, parseDeviceChoice, stationDevice, stationLines } from "./device";
import type { Order, Product } from "./pos-store";

const products: Product[] = [
  { id: "p1", name: "Spanish Latte", category: "Coffee", price: 20, stock: 10, barcode: "", emoji: "☕" },
  { id: "p2", name: "Butter Croissant", category: "Pastries", price: 12, stock: 5, barcode: "", emoji: "🥐" },
  { id: "p3", name: "Coffee Beans 250g", category: "Retail", price: 45, stock: 3, barcode: "", emoji: "🫘" },
];

const order = (lines: Order["lines"]): Order => ({
  id: "o1", number: 101, lines, subtotal: 0, discount: 0, tax: 0, total: 0,
  method: "Cash", tendered: 0, change: 0, paymentStatus: "Paid",
  status: "Pending", createdAt: 0,
});

describe("station line filtering", () => {
  it("splits drinks to bar and pastry/food to kitchen, retail to neither", () => {
    const o = order([
      { name: "Spanish Latte", qty: 1, price: 20, productId: "p1" },
      { name: "Butter Croissant", qty: 2, price: 12, productId: "p2", category: "Pastries" },
      { name: "Coffee Beans 250g", qty: 1, price: 45, productId: "p3" },
    ]);
    expect(stationLines(o, products, "bar").map((l) => l.name)).toEqual(["Spanish Latte"]);
    expect(stationLines(o, products, "kitchen").map((l) => l.name)).toEqual(["Butter Croissant"]);
    expect(stationLines(o, products, "all")).toHaveLength(3);
  });

  it("falls back to product name, and unresolved lines go to bar", () => {
    const o = order([
      { name: "Butter Croissant", qty: 1, price: 12 },
      { name: "Mystery Drink", qty: 1, price: 10 },
    ]);
    expect(stationLines(o, products, "kitchen").map((l) => l.name)).toEqual(["Butter Croissant"]);
    expect(stationLines(o, products, "bar").map((l) => l.name)).toEqual(["Mystery Drink"]);
  });
});

describe("device role gating", () => {
  it("limits devices by role", () => {
    expect(allowedDevices("owner")).toContain("cashier");
    expect(allowedDevices("cashier")).toEqual(["cashier", "customer"]);
    expect(allowedDevices("barista")).toEqual(["station:bar", "station:kitchen", "customer"]);
    expect(allowedDevices("owner")).toEqual(["cashier", "station:bar", "station:kitchen", "customer"]);
  });

  it("locks non-cashier devices to their page", () => {
    expect(deviceAllowsPath("station:bar", "/bar")).toBe(true);
    expect(deviceAllowsPath("station:bar", "/station/bar")).toBe(true);
    expect(deviceAllowsPath("station:bar", "/")).toBe(false);
    expect(deviceAllowsPath("station:kitchen", "/inventory")).toBe(false);
    expect(deviceAllowsPath(stationDevice("grill-1"), "/station/grill-1")).toBe(true);
    expect(deviceAllowsPath(stationDevice("grill-1"), "/station/bar")).toBe(false);
    expect(deviceAllowsPath("customer", "/display")).toBe(true);
    expect(deviceAllowsPath("cashier", "/inventory")).toBe(true);
  });
});

describe("saved device choice", () => {
  it("maps legacy bar/kitchen choices to station devices", () => {
    expect(parseDeviceChoice("bar")).toBe("station:bar");
    expect(parseDeviceChoice("kitchen")).toBe("station:kitchen");
    expect(parseDeviceChoice("station:grill-1")).toBe("station:grill-1");
    expect(parseDeviceChoice("cashier")).toBe("cashier");
    expect(parseDeviceChoice("nope")).toBeNull();
    expect(parseDeviceChoice(null)).toBeNull();
  });

  it("custom stations appear in role gating; deleted stations do not", () => {
    const stations = [
      { id: "grill", name: "Grill", categories: ["Meals" as const], productIds: [], excludedProductIds: [] },
    ];
    expect(allowedDevices("barista", stations)).toEqual(["station:grill", "customer"]);
    expect(allowedDevices("cashier", stations)).toEqual(["cashier", "customer"]);
    expect(allowedDevices("barista", [])).toEqual(["customer"]);
  });
});

import { describe, expect, it } from "vitest";
import {
  allowedDevices,
  clearSavedDevices,
  customerDisplayScopeForStation,
  customerDisplayScopeForUser,
  deviceAllowsPath,
  devicePath,
  parseDeviceChoice,
  readCustomerDisplay,
  readSavedDevice,
  resolveLoggedInDevice,
  saveCustomerDisplay,
  saveDevice,
  stationDevice,
  stationLines,
  subscribeDeviceChoice,
} from "./device";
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

  it("a fresh log in lands on the Cashier; a legacy picker choice is honored until cleared", () => {
    // No saved choice (fresh log in clears it): straight to Cashier.
    expect(resolveLoggedInDevice("owner", null)).toBe("cashier");
    expect(resolveLoggedInDevice("admin", null)).toBe("cashier");
    expect(resolveLoggedInDevice("cashier", null)).toBe("cashier");
    // A display saved by the old picker stays for the current session
    // so a station/customer screen does not suddenly become Cashier.
    expect(resolveLoggedInDevice("owner", "station:bar")).toBe("station:bar");
    expect(resolveLoggedInDevice("owner", "customer")).toBe("customer");
    // A saved choice the role may not run, or a deleted station, falls
    // back to the Cashier instead of reviving the picker.
    expect(resolveLoggedInDevice("cashier", "station:bar")).toBe("cashier");
    expect(resolveLoggedInDevice("owner", "station:deleted", [])).toBe("cashier");
    // Barista accounts never gain the Cashier: first allowed display.
    expect(resolveLoggedInDevice("barista", null)).toBe("station:bar");
    expect(resolveLoggedInDevice("barista", "cashier")).toBe("station:bar");
    expect(resolveLoggedInDevice("barista", null, [])).toBe("customer");
  });

  it("clearing saved choices forgets every business for the user only", () => {
    saveDevice("user-clear", "biz-1", "station:bar");
    saveDevice("user-clear", "biz-2", "customer");
    saveDevice("user-keep", "biz-1", "station:kitchen");
    clearSavedDevices("user-clear");
    expect(readSavedDevice("user-clear", "biz-1")).toBeNull();
    expect(readSavedDevice("user-clear", "biz-2")).toBeNull();
    expect(readSavedDevice("user-keep", "biz-1")).toBe("station:kitchen");
    clearSavedDevices("user-keep");
  });

  it("saving a legacy choice updates it and notifies subscribers", () => {
    let notifications = 0;
    const unsubscribe = subscribeDeviceChoice(() => { notifications += 1; });
    saveDevice("user-1", "biz-1", "station:bar");
    expect(readSavedDevice("user-1", "biz-1")).toBe("station:bar");
    saveDevice("user-1", "biz-1", "cashier");
    expect(readSavedDevice("user-1", "biz-1")).toBe("cashier");
    expect(devicePath(readSavedDevice("user-1", "biz-1")!)).toBe("/");
    expect(notifications).toBe(2);
    unsubscribe();
    saveDevice("user-1", "biz-1", "customer");
    expect(notifications).toBe(2);
    // Choices are per user+business.
    expect(readSavedDevice("user-1", "biz-2")).toBeNull();
  });

  it("customer display toggle persists per scope and defaults Off", () => {
    const userScope = customerDisplayScopeForUser("user-toggle", "biz-1");
    const stationScope = customerDisplayScopeForStation("biz-1");
    expect(readCustomerDisplay(userScope)).toBe(false);
    saveCustomerDisplay(userScope, true);
    expect(readCustomerDisplay(userScope)).toBe(true);
    // Station scope is independent of the logged-in scope.
    expect(readCustomerDisplay(stationScope)).toBe(false);
    saveCustomerDisplay(stationScope, true);
    expect(readCustomerDisplay(stationScope)).toBe(true);
    saveCustomerDisplay(userScope, false);
    expect(readCustomerDisplay(userScope)).toBe(false);
    expect(readCustomerDisplay(stationScope)).toBe(true);
    saveCustomerDisplay(stationScope, false);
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

import type { BusinessRole } from "./cloud-pos-data";
import type { Category, Order, OrderLine, Product } from "./pos-store";

/**
 * Core display devices (Option A: every screen talks to the Supabase
 * database; only the receipt printer / cash drawer are local to the
 * cashier device, and those are a later phase).
 *
 * Cashier Display is the main device and carries all admin access.
 * Bar / Kitchen / Customer displays are locked to their own page.
 */
export type DeviceKind = "cashier" | "bar" | "kitchen" | "customer";
export type StationKind = "bar" | "kitchen" | "all";

export const DEVICE_KINDS: DeviceKind[] = ["cashier", "bar", "kitchen", "customer"];

export const isDeviceKind = (value: unknown): value is DeviceKind =>
  typeof value === "string" && (DEVICE_KINDS as string[]).includes(value);

export function devicePath(device: DeviceKind): string {
  switch (device) {
    case "cashier": return "/";
    case "bar": return "/bar";
    case "kitchen": return "/kitchen";
    case "customer": return "/display";
  }
}

/** Which display devices an account role may choose after login. */
export function allowedDevices(role: BusinessRole): DeviceKind[] {
  switch (role) {
    case "owner":
    case "admin":
      return ["cashier", "bar", "kitchen", "customer"];
    case "cashier":
      return ["cashier", "customer"];
    case "barista":
      return ["bar", "kitchen", "customer"];
  }
}

/**
 * Pages a chosen device may open. The cashier main device may open every
 * page (it is the admin device); the other displays are locked to their
 * own page plus the device picker (so staff can switch / log out).
 */
export function deviceAllowsPath(device: DeviceKind, pathname: string): boolean {
  if (pathname === "/device" || pathname === "/login") return true;
  if (device === "cashier") return true;
  return pathname === devicePath(device);
}

export function deviceStorageKey(userId: string, businessId: string) {
  return `alanzalon-pos-device-${userId}-${businessId}`;
}

export function readSavedDevice(userId: string, businessId: string): DeviceKind | null {
  if (typeof window === "undefined") return null;
  try {
    const value = localStorage.getItem(deviceStorageKey(userId, businessId));
    return isDeviceKind(value) ? value : null;
  } catch {
    return null;
  }
}

export function saveDevice(userId: string, businessId: string, device: DeviceKind) {
  try {
    localStorage.setItem(deviceStorageKey(userId, businessId), device);
  } catch {
    /* Device choice simply will not persist on this browser. */
  }
}

const BAR_CATEGORIES: Category[] = ["Coffee", "Non-Coffee"];
const KITCHEN_CATEGORIES: Category[] = ["Pastries", "Meals"];
// Retail lines appear on neither station: the cashier hands retail items
// (beans, tumbler, ...) directly to the customer at the counter.

/**
 * Resolve an order line's category. New orders carry `category` on the
 * line; older orders fall back to the product catalog by id, then by name.
 * Unresolved lines return null and are shown on the Bar display (safer
 * than hiding a drink nobody prepares).
 */
export function lineCategory(line: OrderLine, products: Product[]): Category | null {
  if (line.category) return line.category;
  const byId = line.productId ? products.find((p) => p.id === line.productId) : undefined;
  if (byId) return byId.category;
  const byName = products.find((p) => p.name === line.name);
  return byName ? byName.category : null;
}

export function stationLines(order: Order, products: Product[], station: StationKind): OrderLine[] {
  if (station === "all") return order.lines;
  return order.lines.filter((line) => {
    const category = lineCategory(line, products);
    if (station === "bar") return category === null || BAR_CATEGORIES.includes(category);
    return category !== null && KITCHEN_CATEGORIES.includes(category);
  });
}

/** Orders that have at least one line for this station, lines filtered. */
export function stationOrders(orders: Order[], products: Product[], station: StationKind) {
  return orders
    .map((order) => ({ order, lines: stationLines(order, products, station) }))
    .filter((entry) => entry.lines.length > 0);
}

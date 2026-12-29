import type { BusinessRole } from "./cloud-pos-data";
import {
  dayKey,
  defaultStations,
  getStations,
  isStationDone,
  lineMatchesStation,
  normalizeOrderStatus,
  orderLineCategory,
  orderStations,
  stationDoneAt,
  type Category,
  type Order,
  type OrderLine,
  type Product,
  type StationConfig,
} from "./pos-store";

/**
 * Core display devices (Option A: every screen talks to the Supabase
 * database; only the receipt printer / cash drawer are local to the
 * cashier device, and those are a later phase).
 *
 * Cashier Display is the main device and carries all admin access.
 * Customer display and each client-configured station display are
 * locked to their own page. A station device choice is stored as
 * "station:<stationId>"; legacy choices "bar"/"kitchen" still resolve
 * to the default Bar/Kitchen stations.
 */
export type DeviceKind = "cashier" | "customer" | `station:${string}`;
/** A station id, or "all" for the cashier's Active Orders view. */
export type StationKind = string;

export const stationDevice = (stationId: string): DeviceKind => `station:${stationId}`;
export const deviceStationId = (device: DeviceKind): string | null =>
  device.startsWith("station:") ? device.slice("station:".length) : null;

export const isDeviceKind = (value: unknown): value is DeviceKind =>
  value === "cashier" || value === "customer" ||
  (typeof value === "string" && value.startsWith("station:") && value.length > "station:".length);

/** Parse a saved device choice, mapping legacy "bar"/"kitchen" values. */
export function parseDeviceChoice(value: unknown): DeviceKind | null {
  if (value === "bar" || value === "kitchen") return stationDevice(value);
  return isDeviceKind(value) ? value : null;
}

export function devicePath(device: DeviceKind): string {
  if (device === "cashier") return "/";
  if (device === "customer") return "/display";
  return `/station/${encodeURIComponent(deviceStationId(device) ?? "")}`;
}

/** Which display devices an account role may choose after login. */
export function allowedDevices(role: BusinessRole, stations: StationConfig[] = defaultStations()): DeviceKind[] {
  const stationDevices = stations.map((s) => stationDevice(s.id));
  switch (role) {
    case "owner":
    case "admin":
      return ["cashier", ...stationDevices, "customer"];
    case "cashier":
      return ["cashier", "customer"];
    case "barista":
      return [...stationDevices, "customer"];
  }
}

/**
 * Pages a chosen device may open. The cashier main device may open every
 * page (it is the admin device); the other displays are locked to their
 * own page plus the device picker (so staff can switch / log out).
 * Legacy /bar and /kitchen URLs still work for the default stations.
 */
export function deviceAllowsPath(device: DeviceKind, pathname: string): boolean {
  if (pathname === "/device" || pathname === "/login") return true;
  if (device === "cashier") return true;
  if (pathname === devicePath(device)) return true;
  const stationId = deviceStationId(device);
  return (stationId === "bar" && pathname === "/bar") || (stationId === "kitchen" && pathname === "/kitchen");
}

export function deviceStorageKey(userId: string, businessId: string) {
  return `alanzalon-pos-device-${userId}-${businessId}`;
}

/**
 * The device choice is an external store: localStorage is the persisted
 * copy, an in-memory copy covers browsers where storage is blocked/full,
 * and subscribers (DeviceGate) are notified synchronously on every pick.
 * This matters because the gate must never act on a stale choice: picking
 * Cashier while the saved device was a station used to race — the gate
 * still held the station, saw "/" as blocked for it, and redirected back
 * to the station display before its state caught up with the pick.
 */
const deviceListeners = new Set<() => void>();
const memoryDeviceChoice = new Map<string, DeviceKind>();
let storageListenerAttached = false;

function notifyDeviceChoice() {
  for (const listener of [...deviceListeners]) listener();
}

export function subscribeDeviceChoice(listener: () => void): () => void {
  deviceListeners.add(listener);
  if (typeof window !== "undefined" && !storageListenerAttached) {
    storageListenerAttached = true;
    // A pick in another tab wins over this tab's in-memory copy.
    window.addEventListener("storage", (event) => {
      if (event.key) memoryDeviceChoice.delete(event.key);
      notifyDeviceChoice();
    });
  }
  return () => deviceListeners.delete(listener);
}

export function readSavedDevice(userId: string, businessId: string): DeviceKind | null {
  const key = deviceStorageKey(userId, businessId);
  const memory = memoryDeviceChoice.get(key);
  if (memory) return memory;
  if (typeof window === "undefined") return null;
  try {
    return parseDeviceChoice(localStorage.getItem(key));
  } catch {
    return null;
  }
}

export function saveDevice(userId: string, businessId: string, device: DeviceKind) {
  const key = deviceStorageKey(userId, businessId);
  memoryDeviceChoice.set(key, device);
  try {
    localStorage.setItem(key, device);
  } catch {
    /* Storage blocked/full: the in-memory copy still applies this session. */
  }
  notifyDeviceChoice();
}

/**
 * Where the gate should redirect a locked device that opened a page it may
 * not see — or null to stay. A fresh explicit pick (`savedDevice`) always
 * wins over a stale in-state device: if they differ, the pick is still
 * being applied and no redirect may fire.
 */
export function deviceRedirectPath(
  device: DeviceKind | null,
  savedDevice: DeviceKind | null,
  pathname: string,
  allowed: DeviceKind[],
): string | null {
  if (savedDevice !== device) return null;
  if (!device || !allowed.includes(device)) return null;
  if (pathname === "/device" || deviceAllowsPath(device, pathname)) return null;
  return devicePath(device);
}

/**
 * Resolve an order line's category. New orders carry `category` on the
 * line; older orders fall back to the product catalog by id, then by name.
 */
export function lineCategory(line: OrderLine, products: Product[]): Category | null {
  return orderLineCategory(line, products);
}

function resolveStation(
  station: StationConfig | string,
  stations: StationConfig[],
): StationConfig | undefined {
  return typeof station === "string" ? stations.find((s) => s.id === station) : station;
}

export function stationLines(
  order: Order,
  products: Product[],
  station: StationConfig | "all" | string,
  stations: StationConfig[] = getStations(),
): OrderLine[] {
  if (station === "all") return order.lines;
  const config = resolveStation(station, stations);
  if (!config) return [];
  return order.lines.filter((line) => lineMatchesStation(line, products, config, stations));
}

/** Orders that have at least one line for this station, lines filtered. */
export function stationOrders(
  orders: Order[],
  products: Product[],
  station: StationConfig | "all" | string,
  stations: StationConfig[] = getStations(),
) {
  return orders
    .map((order) => ({ order, lines: stationLines(order, products, station, stations) }))
    .filter((entry) => entry.lines.length > 0);
}

const byOldestFirst = (a: Order, b: Order) => a.createdAt - b.createdAt || a.number - b.number;

/**
 * The station rail: unfinished tickets, oldest (next to make) at the left.
 * A ticket leaves the rail when its own station marks it ready, even if
 * another station is still working on the same order.
 */
export function stationRail(
  orders: Order[],
  products: Product[],
  station: StationConfig | "all" | string,
  stations: StationConfig[] = getStations(),
) {
  const stationId = station === "all" ? "all" : resolveStation(station, stations)?.id;
  if (!stationId) return [];
  return stationOrders(orders, products, station, stations)
    .filter(({ order }) => {
      if (stationId !== "all") return !isStationDone(order, stationId);
      const needed = orderStations(order, products, stations);
      return needed.length
        ? needed.some((s) => !isStationDone(order, s))
        : normalizeOrderStatus(order.status) !== "Done";
    })
    .sort((a, b) => byOldestFirst(a.order, b.order));
}

export interface StationHistoryEntry {
  order: Order;
  lines: OrderLine[];
  finishedAt: number;
}

/**
 * Today's finished tickets for this station, newest first — the History
 * list staff can Recall from. Derived from the synced orders themselves
 * (per-station finished timestamps), so it is identical on every device.
 */
export function stationHistory(
  orders: Order[],
  products: Product[],
  station: StationConfig | "all" | string,
  now: number = Date.now(),
  stations: StationConfig[] = getStations(),
): StationHistoryEntry[] {
  const stationId = station === "all" ? "all" : resolveStation(station, stations)?.id;
  if (!stationId) return [];
  const today = dayKey(new Date(now));
  return stationOrders(orders, products, station, stations)
    .flatMap(({ order, lines }) => {
      const needed = stationId === "all" ? orderStations(order, products, stations) : [stationId];
      if (!needed.length) {
        // Lines match no station (e.g. Retail-only): finished via Active Orders.
        if (normalizeOrderStatus(order.status) !== "Done") return [];
        const finishedAt = order.paidAt ?? order.createdAt;
        return dayKey(new Date(finishedAt)) === today ? [{ order, lines, finishedAt }] : [];
      }
      if (!needed.every((s) => isStationDone(order, s))) return [];
      const finishedAt = Math.max(...needed.map((s) => stationDoneAt(order, s) ?? 0));
      return dayKey(new Date(finishedAt)) === today ? [{ order, lines, finishedAt }] : [];
    })
    .sort((a, b) => b.finishedAt - a.finishedAt || b.order.number - a.order.number);
}

import { useSyncExternalStore } from "react";
import {
  dayKey,
  deriveOrderStatus,
  getStations,
  normalizeOrderStatus,
  normalizeStationDone,
  type CartLine,
  type Order,
  type PosSettings,
  type Product,
  type State,
  type StoreDetails,
} from "./pos-store";

/**
 * Local (IP / shop Wi-Fi) transport between the Cashier app and station
 * devices, running in parallel with Supabase cloud sync.
 *
 * The Cashier Android app hosts a small native HTTP server (see
 * android/.../LocalServer.java). The Cashier web app publishes a snapshot
 * of the shop state to it through the AlanzalonLocal JS bridge; station
 * devices long-poll that snapshot over the LAN and POST Mark Ready /
 * Recall actions back. The Cashier applies those actions to the shared
 * store, so they also flow into the normal cloud queue — cloud remains
 * the backup/sync of record, local is the fast in-shop path.
 *
 * Merge rules (local + cloud must not duplicate or resurrect tickets):
 * - Orders are keyed by id; the Cashier snapshot wins for orders it knows.
 * - Orders only on this device are kept (never deleted by a snapshot).
 * - This device's not-yet-acknowledged station actions are re-applied on
 *   top of every snapshot, so a ticket this station just marked ready
 *   does not bounce back while the action is in flight. The Cashier
 *   publishes the action ids it has applied; those clear the queue.
 * - Action ids are UUIDs and the Cashier dedupes them, so retries and
 *   the parallel cloud patch (same order id, same station timestamp)
 *   are idempotent.
 */

export const LOCAL_PORT = 8787;

export interface LocalSnapshot {
  v: 1;
  businessId: string;
  generatedAt: number;
  /** Station action ids the Cashier has applied (idempotency / ack). */
  appliedActionIds: string[];
  products: Product[];
  orders: Order[];
  settings: PosSettings;
  store: StoreDetails;
  nextNumber: number;
  /** Cashier's current cart, for cross-device Customer display. */
  cart: CartLine[];
  orderType: State["orderType"];
  pagerNumber: string;
}

export interface LocalStationAction {
  id: string;
  type: "markReady" | "recall";
  orderId: string;
  stationId: string;
  at: number;
  businessId: string;
}

/** Native bridge exposed by the Android shell (Cashier server control). */
export interface AlanzalonLocalBridge {
  startServer(businessId: string, token: string): string;
  stopServer(): void;
  publish(snapshotJson: string): void;
  getServerInfo(): string;
  pollActions(): string;
  ackActions(idsJson: string): void;
}

export interface LocalServerInfo {
  running: boolean;
  ip: string;
  port: number;
  clients: number;
  pendingActions: number;
  error?: string;
}

export function localBridge(): AlanzalonLocalBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = (window as unknown as { AlanzalonLocal?: AlanzalonLocalBridge }).AlanzalonLocal;
  return bridge && typeof bridge.startServer === "function" ? bridge : null;
}

export const isValidPairingCode = (value: unknown): value is string =>
  typeof value === "string" && /^\d{6}$/.test(value);

export function generatePairingCode(random: () => number = Math.random): string {
  return String(Math.floor(random() * 1_000_000)).padStart(6, "0");
}

/** Parse a manually entered Cashier address: "192.168.1.50" or "192.168.1.50:8787". */
export function parseLocalEndpoint(input: string): { host: string; port: number } | null {
  const clean = input.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  const match = /^([a-zA-Z0-9.-]+)(?::(\d{1,5}))?$/.exec(clean);
  if (!match) return null;
  const host = match[1]!;
  const port = match[2] ? Number(match[2]) : LOCAL_PORT;
  if (!host.includes(".") && host !== "localhost") return null;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host, port };
}

export const localBaseUrl = (endpoint: { host: string; port: number }) =>
  `http://${endpoint.host}:${endpoint.port}`;

export class LocalConnectError extends Error {
  constructor(public kind: "unreachable" | "badCode" | "noSnapshot") {
    super(kind);
  }
}

/**
 * One-shot snapshot fetch for adding this device as a station from the
 * Log In page (no account login). The pairing code is the credential;
 * the business id is learned from the Cashier's snapshot, so it is
 * only sent when already known. Throws LocalConnectError.
 */
export async function fetchLocalSnapshot(
  endpoint: { host: string; port: number },
  code: string,
  businessId?: string,
): Promise<LocalSnapshot> {
  let response: Response;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    response = await fetch(`${localBaseUrl(endpoint)}/state?since=0`, {
      headers: {
        "X-Alanzalon-Token": code,
        ...(businessId ? { "X-Alanzalon-Business": businessId } : {}),
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);
  } catch {
    throw new LocalConnectError("unreachable");
  }
  if (response.status === 401 || response.status === 403) {
    throw new LocalConnectError("badCode");
  }
  if (!response.ok) throw new LocalConnectError("unreachable");
  const body = (await response.json().catch(() => null)) as
    | { snapshot?: LocalSnapshot }
    | null;
  const snapshot = body?.snapshot;
  if (!snapshot || snapshot.v !== 1 || !snapshot.businessId) {
    throw new LocalConnectError("noSnapshot");
  }
  return snapshot;
}

/**
 * Snapshot the Cashier publishes: catalog, settings, store, cart, and the
 * orders stations need — everything still pending (any day) plus today's
 * finished tickets for History. Older finished orders stay cloud-only.
 */
export function buildLocalSnapshot(
  state: State,
  businessId: string,
  appliedActionIds: string[],
  now: number = Date.now(),
): LocalSnapshot {
  const today = dayKey(new Date(now));
  return {
    v: 1,
    businessId,
    generatedAt: now,
    appliedActionIds: appliedActionIds.slice(-200),
    products: state.products,
    orders: state.orders.filter(
      (order) => normalizeOrderStatus(order.status) !== "Done" || dayKey(new Date(order.createdAt)) === today,
    ),
    settings: state.settings,
    store: state.store,
    nextNumber: state.nextNumber,
    cart: state.cart,
    orderType: state.orderType,
    pagerNumber: state.pagerNumber,
  };
}

/** Apply one station action to an order copy (pure; used for merge reapply). */
export function applyActionToOrder(
  order: Order,
  action: LocalStationAction,
  products: Product[],
  settings: PosSettings,
): Order {
  const stationDone = normalizeStationDone(order);
  if (action.type === "markReady") {
    if (stationDone[action.stationId] === undefined) stationDone[action.stationId] = action.at;
  } else {
    if (normalizeOrderStatus(order.status) === "Done") {
      // Materialize legacy completion so other stations stay finished.
      const legacyAt = order.paidAt ?? order.createdAt;
      for (const station of getStations(settings)) {
        if (stationDone[station.id] === undefined) stationDone[station.id] = legacyAt;
      }
    }
    delete stationDone[action.stationId];
  }
  const next: Order = {
    ...order,
    stationDone,
    barDoneAt: stationDone["bar"],
    kitchenDoneAt: stationDone["kitchen"],
  };
  next.status = action.type === "recall"
    ? "Pending"
    : deriveOrderStatus(next, products, getStations(settings));
  return next;
}

export interface LocalMergeResult {
  patch: Partial<State>;
  /** Pending actions the Cashier has not acknowledged yet. */
  remainingPending: LocalStationAction[];
}

/**
 * Merge a Cashier snapshot into this device's state. Snapshot wins for
 * known orders/products/settings/store; local-only orders survive;
 * unacknowledged local station actions are re-applied on top.
 * `includeCart` is for the Customer display (shows the Cashier's cart);
 * station devices keep their own (empty) cart untouched.
 */
export function mergeLocalSnapshot(
  current: State,
  snapshot: LocalSnapshot,
  pendingActions: LocalStationAction[],
  options: { includeCart?: boolean } = {},
): LocalMergeResult {
  const applied = new Set(snapshot.appliedActionIds ?? []);
  const remainingPending = pendingActions.filter((action) => !applied.has(action.id));

  const byId = new Map<string, Order>();
  for (const order of current.orders) byId.set(order.id, order);
  for (const order of snapshot.orders) byId.set(order.id, order);
  let orders = [...byId.values()].sort((a, b) => b.createdAt - a.createdAt || b.number - a.number);
  for (const action of remainingPending) {
    orders = orders.map((order) =>
      order.id === action.orderId
        ? applyActionToOrder(order, action, snapshot.products, snapshot.settings)
        : order,
    );
  }

  const patch: Partial<State> = {
    products: snapshot.products,
    orders,
    settings: snapshot.settings,
    store: snapshot.store,
    nextNumber: Math.max(current.nextNumber, snapshot.nextNumber),
  };
  if (options.includeCart) {
    patch.cart = snapshot.cart ?? [];
    patch.orderType = snapshot.orderType ?? null;
    patch.pagerNumber = snapshot.pagerNumber ?? "";
  }
  return { patch, remainingPending };
}

/* ------------------------------------------------------------------ */
/* Connection status (shared by headers and the connection card)       */
/* ------------------------------------------------------------------ */

export type LocalStatusMode = "off" | "server" | "local" | "cloud" | "error";
export interface LocalStatus {
  mode: LocalStatusMode;
  /** Cashier server address, when known. */
  ip?: string;
  port?: number;
  /** Station devices seen by the Cashier server recently. */
  clients?: number;
  message?: string;
}

let localStatus: LocalStatus = { mode: "off" };
const statusListeners = new Set<() => void>();

export function setLocalStatus(next: LocalStatus) {
  if (
    localStatus.mode === next.mode &&
    localStatus.ip === next.ip &&
    localStatus.port === next.port &&
    localStatus.clients === next.clients &&
    localStatus.message === next.message
  ) return;
  localStatus = next;
  statusListeners.forEach((listener) => listener());
}

export function getLocalStatus(): LocalStatus {
  return localStatus;
}

export function useLocalStatus(): LocalStatus {
  return useSyncExternalStore(
    (listener) => {
      statusListeners.add(listener);
      return () => statusListeners.delete(listener);
    },
    () => localStatus,
    () => localStatus,
  );
}

/* ------------------------------------------------------------------ */
/* Saved station-side connection (Cashier IP + code override)          */
/* ------------------------------------------------------------------ */

const endpointKey = (businessId: string) => `alanzalon-pos-local-endpoint-${businessId}`;
const codeKey = (businessId: string) => `alanzalon-pos-local-code-${businessId}`;
const pendingKey = (businessId: string) => `alanzalon-pos-local-pending-${businessId}`;
const appliedKey = (businessId: string) => `alanzalon-pos-local-applied-${businessId}`;

function readStorage(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function writeStorage(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* storage blocked/full: connection just won't persist */ }
}

export function readLocalEndpoint(businessId: string): { host: string; port: number } | null {
  const raw = readStorage(endpointKey(businessId));
  return raw ? parseLocalEndpoint(raw) : null;
}
export function saveLocalEndpoint(businessId: string, input: string | null) {
  writeStorage(endpointKey(businessId), input);
}
export function readLocalCodeOverride(businessId: string): string | null {
  const raw = readStorage(codeKey(businessId));
  return isValidPairingCode(raw) ? raw : null;
}
export function saveLocalCodeOverride(businessId: string, code: string | null) {
  writeStorage(codeKey(businessId), code);
}

/* ------------------------------------------------------------------ */
/* Pending station actions (persisted; retried until Cashier acks)     */
/* ------------------------------------------------------------------ */

let pendingBusinessId: string | null = null;
let pendingActions: LocalStationAction[] = [];
let flushPending: (() => void) | null = null;

export function initPendingActions(businessId: string): LocalStationAction[] {
  pendingBusinessId = businessId;
  try {
    const parsed = JSON.parse(readStorage(pendingKey(businessId)) ?? "[]") as unknown;
    pendingActions = Array.isArray(parsed)
      ? parsed.filter((a): a is LocalStationAction => Boolean(
          a && typeof a === "object" &&
          typeof (a as LocalStationAction).id === "string" &&
          ((a as LocalStationAction).type === "markReady" || (a as LocalStationAction).type === "recall") &&
          typeof (a as LocalStationAction).orderId === "string" &&
          typeof (a as LocalStationAction).stationId === "string",
        ))
      : [];
  } catch {
    pendingActions = [];
  }
  return pendingActions;
}

export function getPendingActions(): LocalStationAction[] {
  return pendingActions;
}

function persistPending() {
  if (pendingBusinessId) writeStorage(pendingKey(pendingBusinessId), JSON.stringify(pendingActions));
}

export function setPendingActions(actions: LocalStationAction[]) {
  pendingActions = actions;
  persistPending();
}

/** Register the provider's flush attempt (called when an action is queued). */
export function registerPendingFlusher(flusher: (() => void) | null) {
  flushPending = flusher;
}

/**
 * Queue a Mark Ready / Recall for the Cashier server. The caller has
 * already applied it locally (optimistic) and the cloud queue carries
 * the same change in parallel; this is the fast in-shop path.
 */
export function sendLocalStationAction(action: Omit<LocalStationAction, "id">) {
  if (!pendingBusinessId || action.businessId !== pendingBusinessId) return;
  pendingActions = [...pendingActions, { ...action, id: crypto.randomUUID() }];
  persistPending();
  flushPending?.();
}

/** Cashier-side applied action ids, persisted so restarts stay idempotent. */
export function readAppliedActionIds(businessId: string): string[] {
  try {
    const parsed = JSON.parse(readStorage(appliedKey(businessId)) ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string").slice(-200) : [];
  } catch {
    return [];
  }
}
export function saveAppliedActionIds(businessId: string, ids: string[]) {
  writeStorage(appliedKey(businessId), JSON.stringify(ids.slice(-200)));
}

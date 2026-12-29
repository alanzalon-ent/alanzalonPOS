import { useSyncExternalStore } from "react";
import { patchOrderStatus, postOrder } from "./pos-api";
import { computeShiftSummary, isValidShift, type CashDrawerMovement, type CashMovementType, type Shift, type ShiftSummary } from "./shift";

export { computeShiftSummary, type CashDrawerMovement, type CashMovementType, type Shift, type ShiftSummary };

export type Category = "Coffee" | "Non-Coffee" | "Pastries" | "Meals" | "Retail";
export interface Product { id: string; name: string; category: Category; price: number; stock: number; barcode: string; emoji: string; }
export interface SpecialRequestPreset { id: string; label: string; price: number; }
export interface CartLine { product: Product; qty: number; note?: string; addons?: SpecialRequestPreset[]; }
export const ORDER_TYPES = ["Dine In", "Take Out", "Delivery"] as const;
export type OrderType = (typeof ORDER_TYPES)[number];
export const isOrderType = (value: unknown): value is OrderType => ORDER_TYPES.some((type) => type === value);
export const orderTypeLabel = (value: unknown) => isOrderType(value) ? value : "Not specified";
export type PaymentMethod = string;
export type PaymentStatus = "Paid" | "Unpaid";
export const SPLIT_CASH_CARD = "Cash + Card" as const;
export interface PaymentSplit { method: PaymentMethod; amount: number; tendered?: number; change?: number; }
export const CURRENCIES = ["PHP", "USD", "SAR"] as const;
export type Currency = (typeof CURRENCIES)[number];
export const isCurrency = (v: unknown): v is Currency => CURRENCIES.some((c) => c === v);
export type Language = "en" | "ar";
export const isLanguage = (v: unknown): v is Language => v === "en" || v === "ar";
export interface StoreDetails { name: string; owner: string; logo: string; address: string; contact: string; instagram: string; }
export interface PosSettings { itemDiscounts: boolean; currency: Currency; paymentOptions: string[]; vatRate?: number; /** true = menu prices already include VAT; false/undefined = VAT added on top (default, legacy behavior). */ vatIncluded?: boolean; specialRequests?: SpecialRequestPreset[]; /** Client-configured preparation stations. Undefined = defaults (Bar/Kitchen); [] = client deleted every station. */ stations?: StationConfig[]; /** true = uploaded store logo also becomes the in-app logo (headers/login/loading). Android launcher icon stays the bundled default. */ useStoreLogoAsAppLogo?: boolean; /** 6-digit pairing code for the local (IP/Wi-Fi) station connection; rides in store_details jsonb. */ localPairingCode?: string | undefined; }
/**
 * A client-configured preparation station (e.g. Bar, Kitchen, Grill).
 * The client toggles products On/Off in Admin -> Stations; only On
 * products appear here. `productIds` is that On selection (saved with
 * empty categories/exclusions). Legacy/default stations may still carry
 * category selection until first edited and saved in the toggle form,
 * which writes the explicit product selection.
 */
export interface StationConfig {
  id: string;
  name: string;
  categories: Category[];
  /** Product ids that always appear here, whatever their category. */
  productIds: string[];
  /** Product ids that never appear here, even if their category matches. */
  excludedProductIds: string[];
}
export const CATEGORIES: Category[] = ["Coffee", "Non-Coffee", "Pastries", "Meals", "Retail"];
/** Defaults for existing/new businesses; stable ids keep legacy timestamps mapped. */
export const defaultStations = (): StationConfig[] => [
  { id: "bar", name: "Bar", categories: ["Coffee", "Non-Coffee"], productIds: [], excludedProductIds: [] },
  { id: "kitchen", name: "Kitchen", categories: ["Pastries", "Meals"], productIds: [], excludedProductIds: [] },
];
const cleanIds = (value: unknown): string[] =>
  Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === "string" && v.length > 0))] : [];
/** Sanitize station config from storage/cloud; invalid entries are dropped. */
export function normalizeStations(value: unknown): StationConfig[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const stations: StationConfig[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Partial<StationConfig>;
    const id = typeof r.id === "string" ? r.id.trim() : "";
    const name = typeof r.name === "string" ? r.name.trim() : "";
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    stations.push({
      id,
      name,
      categories: Array.isArray(r.categories) ? CATEGORIES.filter((c) => r.categories!.includes(c)) : [],
      productIds: cleanIds(r.productIds),
      excludedProductIds: cleanIds(r.excludedProductIds),
    });
  }
  return stations;
}
export interface PersonRecord { id: string; name: string; contact: string; }
export interface OrderLine { name: string; qty: number; price: number; productId?: string; category?: Category; addons?: SpecialRequestPreset[]; note?: string; }
export type OrderStatus = "Pending" | "Ready" | "Done";
/**
 * Legacy orders stored as "Preparing" or "Ready" (both removed steps —
 * stations now have one rail and one "Mark Ready" tap) load as "Pending".
 */
export const normalizeOrderStatus = (value: unknown): OrderStatus =>
  value === "Done" ? "Done" : "Pending";
/** A station id from StationConfig ("bar"/"kitchen" for the defaults). */
export type StationKey = string;
export interface Order {
  id: string; number: number; lines: OrderLine[];
  orderType?: OrderType | null; pagerNumber?: string;
  subtotal: number; discount: number; tax: number; taxRate?: number; /** Recorded at sale time: true if prices already included VAT. Legacy orders: undefined = added on top. */ taxIncluded?: boolean; total: number;
  method: PaymentMethod; tendered: number; change: number;
  payments?: PaymentSplit[];
  paymentStatus?: PaymentStatus; paidAt?: number;
  shiftId?: string;
  status: OrderStatus; createdAt: number; currency?: Currency;
  /**
   * Per-station completion timestamps (ms). "Mark Ready" on Bar sets
   * barDoneAt only, so a mixed drink+pastry order stays on the Kitchen
   * rail until Kitchen also marks it. Overall status is "Done" once every
   * station that has lines is finished. Legacy Done orders have neither
   * timestamp; they read as finished at paidAt/createdAt on both stations.
   */
  barDoneAt?: number | undefined; kitchenDoneAt?: number | undefined;
  /** Canonical per-station completion map: station id -> finished-at ms. */
  stationDone?: Record<string, number> | undefined;
}
export interface HeldOrder { id: string; lines: CartLine[]; at: number; orderType?: OrderType | null; pagerNumber?: string; }

export const TAX_RATE = 0.12; // Default VAT (configurable in Admin Settings, e.g. 0.15 for Saudi VAT)
export const SAUDI_VAT_RATE = 0.15;
export const DISCOUNT_RATE = 0.2; // Senior/PWD
export const defaultSpecialRequests: SpecialRequestPreset[] = [
  { id: "less-ice", label: "Less Ice", price: 0 },
  { id: "no-sugar", label: "No Sugar", price: 0 },
  { id: "less-sweet", label: "Less Sweet", price: 0 },
  { id: "extra-hot", label: "Extra Hot", price: 0 },
  { id: "oat-milk", label: "Oat Milk", price: 25 },
  { id: "extra-shot", label: "Extra Shot", price: 30 },
];

const P = (id: string, name: string, category: Category, price: number, stock: number, emoji: string): Product =>
  ({ id, name, category, price, stock, emoji, barcode: `4800${id.padStart(6, "0")}` });

export const seedProducts: Product[] = [
  P("1", "Americano", "Coffee", 120, 48, "☕"), P("2", "Café Latte", "Coffee", 150, 36, "🥛"),
  P("3", "Spanish Latte", "Coffee", 165, 22, "🍮"), P("4", "Caramel Macchiato", "Coffee", 175, 8, "🍯"),
  P("5", "Cold Brew", "Coffee", 160, 14, "🧊"), P("6", "Matcha Latte", "Non-Coffee", 170, 18, "🍵"),
  P("7", "Chocolate", "Non-Coffee", 140, 25, "🍫"), P("8", "Strawberry Milk", "Non-Coffee", 155, 4, "🍓"),
  P("9", "Calamansi Juice", "Non-Coffee", 95, 30, "🍋"), P("10", "Butter Croissant", "Pastries", 95, 12, "🥐"),
  P("11", "Ensaymada", "Pastries", 85, 20, "🧁"), P("12", "Blueberry Muffin", "Pastries", 90, 0, "🫐"),
  P("13", "Cinnamon Roll", "Pastries", 110, 9, "🌀"), P("14", "Chicken Adobo Rice", "Meals", 220, 15, "🍛"),
  P("15", "Tapsilog", "Meals", 240, 11, "🍳"), P("16", "Club Sandwich", "Meals", 210, 7, "🥪"),
  P("17", "Coffee Beans 250g", "Retail", 450, 16, "🫘"), P("18", "Tumbler", "Retail", 590, 6, "🥤"),
];

export interface State {
  products: Product[]; cart: CartLine[]; orders: Order[]; held: HeldOrder[];
  discountOn: boolean; connected: boolean; nextNumber: number;
  store: StoreDetails; settings: PosSettings; staff: PersonRecord[]; customers: PersonRecord[];
  closedDays: string[]; storageError: boolean;
  orderType: OrderType | null; pagerNumber: string; language: Language;
  activeShift: Shift | null; shifts: Shift[];
}
const initialState: State = { products: seedProducts, cart: [], orders: [], held: [], discountOn: false, connected: true, nextNumber: 101,
  store: { name: "Your Store", owner: "", logo: "", address: "", contact: "", instagram: "" },
  settings: { itemDiscounts: true, currency: "PHP", paymentOptions: ["Cash", "GCash", "Card"], vatRate: TAX_RATE, vatIncluded: false, specialRequests: defaultSpecialRequests, stations: defaultStations(), useStoreLogoAsAppLogo: false },
  staff: [], customers: [], closedDays: [], storageError: false, orderType: null, pagerNumber: "", language: "en",
  activeShift: null, shifts: [],
};
let state: State = initialState;
const STORAGE_KEY = "alanzalon-pos-v2";
let activeStorageKey = STORAGE_KEY;
export interface PosPersistence {
  validate(previous: State, next: State): void;
  changed(previous: State, next: State): void;
}
let persistence: PosPersistence | null = null;
export function getPosState(): State { return state; }
export function installPosPersistence(adapter: PosPersistence | null) { persistence = adapter; }
export function replacePosState(snapshot: Partial<State>, storageKey?: string) {
  if (storageKey) activeStorageKey = storageKey;
  const adapter = persistence;
  persistence = null;
  try { set(snapshot); } finally { persistence = adapter; }
}
export function restoreLocalPos() {
  persistence = null;
  activeStorageKey = STORAGE_KEY;
  hydrated = false;
  state = initialState;
  pos.hydrate();
  listeners.forEach((l) => l());
}
export function emptyPosState(): State { return { ...initialState, products: [], settings: { ...initialState.settings, currency: "SAR", vatRate: SAUDI_VAT_RATE, vatIncluded: false, paymentOptions: ["Cash", "Card", "mada"], specialRequests: [], stations: defaultStations(), useStoreLogoAsAppLogo: false } }; }

export function parsePosSnapshot(raw: string | null): Partial<State> | null {
  if (!raw) return null;
  const { taxOn: _legacyTaxOn, ...saved } = JSON.parse(raw) as Partial<State> & { taxOn?: unknown };
  if (!Array.isArray(saved.products) || !Array.isArray(saved.orders) || !saved.store || !saved.settings || !Array.isArray(saved.settings.paymentOptions)) return null;
  const safeSettings: PosSettings = {
    itemDiscounts: Boolean(saved.settings.itemDiscounts),
    currency: isCurrency(saved.settings.currency) ? saved.settings.currency : "PHP",
    paymentOptions: saved.settings.paymentOptions,
    vatRate: getVatRate(saved.settings),
    vatIncluded: saved.settings.vatIncluded === true,
    specialRequests: Array.isArray(saved.settings.specialRequests)
      ? saved.settings.specialRequests.filter((r): r is SpecialRequestPreset => Boolean(r && typeof r.id === "string" && typeof r.label === "string" && typeof r.price === "number" && r.price >= 0))
      : defaultSpecialRequests,
    stations: normalizeStations(saved.settings.stations) ?? defaultStations(),
    useStoreLogoAsAppLogo: saved.settings.useStoreLogoAsAppLogo === true,
    ...(typeof saved.settings.localPairingCode === "string" && /^\d{6}$/.test(saved.settings.localPairingCode) ? { localPairingCode: saved.settings.localPairingCode } : {}),
  };
  return {
    ...saved,
    orders: saved.orders.map((order) => ({
      ...order,
      status: normalizeOrderStatus(order.status),
      ...(typeof order.barDoneAt === "number" && Number.isFinite(order.barDoneAt) ? { barDoneAt: order.barDoneAt } : { barDoneAt: undefined }),
      ...(typeof order.kitchenDoneAt === "number" && Number.isFinite(order.kitchenDoneAt) ? { kitchenDoneAt: order.kitchenDoneAt } : { kitchenDoneAt: undefined }),
      ...(Object.keys(normalizeStationDone(order)).length ? { stationDone: normalizeStationDone(order) } : {}),
    })),
    settings: safeSettings,
    orderType: isOrderType(saved.orderType) ? saved.orderType : null,
    pagerNumber: typeof saved.pagerNumber === "string" ? saved.pagerNumber : "",
    language: isLanguage(saved.language) ? saved.language : "en",
    activeShift: isValidShift(saved.activeShift, isCurrency) ? saved.activeShift : null,
    shifts: Array.isArray(saved.shifts) ? saved.shifts.filter((s) => isValidShift(s, isCurrency)) : [],
    connected: true,
    storageError: false,
  };
}

export function readStoredPosSnapshot(storageKey = STORAGE_KEY): Partial<State> | null {
  if (typeof window === "undefined") return null;
  try { return parsePosSnapshot(localStorage.getItem(storageKey)); }
  catch { return null; }
}
export function readLocalPosSnapshot() { return readStoredPosSnapshot(STORAGE_KEY); }
let hydrated = false;
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  const previous = state;
  const next = { ...state, ...patch };
  persistence?.validate(previous, next);
  state = next;
  if (hydrated && typeof window !== "undefined") {
    try { localStorage.setItem(activeStorageKey, JSON.stringify({ ...state, connected: true, storageError: false })); }
    catch { state = { ...state, storageError: true }; }
  }
  listeners.forEach((l) => l());
  persistence?.changed(previous, state);
};
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };

export function usePos<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => sel(state), () => sel(state));
}

export const getVatRate = (settings: Pick<PosSettings, "vatRate"> = state.settings) =>
  typeof settings.vatRate === "number" && Number.isFinite(settings.vatRate) && settings.vatRate >= 0 && settings.vatRate <= 1 ? settings.vatRate : TAX_RATE;
export const vatPercent = (rate: number) => Math.round(rate * 10000) / 100;
export const getVatIncluded = (settings: Pick<PosSettings, "vatIncluded"> = state.settings) => settings.vatIncluded === true;
export const getSpecialRequests = (settings: Pick<PosSettings, "specialRequests"> = state.settings): SpecialRequestPreset[] =>
  Array.isArray(settings.specialRequests) ? settings.specialRequests : defaultSpecialRequests;
/** Configured stations; defaults until the client saves their own list. */
export const getStations = (settings: Pick<PosSettings, "stations"> = state.settings): StationConfig[] =>
  normalizeStations(settings.stations) ?? defaultStations();
/** Bundled Alanzalon Enterprise logo: default app branding everywhere. */
export const DEFAULT_APP_LOGO = "/alanzalon-enterprise-logo.png";
export const getUseStoreLogoAsAppLogo = (settings: Pick<PosSettings, "useStoreLogoAsAppLogo"> = state.settings) =>
  settings.useStoreLogoAsAppLogo === true;
/**
 * Logo shown on in-app branding surfaces (login, Cashier/station/customer
 * headers, loading screens). Toggle ON + uploaded store logo = that logo;
 * otherwise the bundled Alanzalon Enterprise default. Note: the Android
 * launcher icon is bundled in the APK and cannot change from an upload.
 */
export function appLogoSrc(
  settings: Pick<PosSettings, "useStoreLogoAsAppLogo"> = state.settings,
  store: Pick<StoreDetails, "logo"> = state.store,
): string {
  const uploaded = typeof store.logo === "string" ? store.logo.trim() : "";
  return getUseStoreLogoAsAppLogo(settings) && uploaded ? uploaded : DEFAULT_APP_LOGO;
}
/** Merge the stationDone map with legacy bar/kitchen timestamps. */
export function normalizeStationDone(order: Pick<Order, "stationDone" | "barDoneAt" | "kitchenDoneAt">): Record<string, number> {
  const done: Record<string, number> = {};
  if (order.stationDone && typeof order.stationDone === "object") {
    for (const [id, at] of Object.entries(order.stationDone)) {
      if (id && typeof at === "number" && Number.isFinite(at)) done[id] = at;
    }
  }
  if (done["bar"] === undefined && typeof order.barDoneAt === "number" && Number.isFinite(order.barDoneAt)) done["bar"] = order.barDoneAt;
  if (done["kitchen"] === undefined && typeof order.kitchenDoneAt === "number" && Number.isFinite(order.kitchenDoneAt)) done["kitchen"] = order.kitchenDoneAt;
  return done;
}
export const lineAddonTotal = (addons?: SpecialRequestPreset[]) => addons?.reduce((s, a) => s + a.price, 0) ?? 0;
export const lineUnitPrice = (line: Pick<CartLine, "product" | "addons">) => line.product.price + lineAddonTotal(line.addons);
export const isUnpaidOrder = (order: Pick<Order, "paymentStatus">) => order.paymentStatus === "Unpaid";

/** Category of an order line, falling back to the catalog for legacy lines. */
export function orderLineCategory(line: OrderLine, products: Product[]): Category | null {
  if (line.category) return line.category;
  const byId = line.productId ? products.find((p) => p.id === line.productId) : undefined;
  if (byId) return byId.category;
  return products.find((p) => p.name === line.name)?.category ?? null;
}

/** Catalog product behind a line (by id, then legacy name match). */
export function orderLineProduct(line: OrderLine, products: Product[]): Product | undefined {
  return (line.productId ? products.find((p) => p.id === line.productId) : undefined)
    ?? products.find((p) => p.name === line.name);
}

/**
 * Does this line appear on this station? Excluded products never do;
 * included products always do; otherwise the line's category decides.
 * Unresolved lines (deleted product, no category) go to the default Bar
 * station if it exists, else the first station — safer than hiding a
 * drink nobody prepares. Lines matching no station (e.g. Retail with the
 * defaults) show only in Cashier Active Orders and never block Done.
 */
export function lineMatchesStation(line: OrderLine, products: Product[], station: StationConfig, stations: StationConfig[] = getStations()): boolean {
  const product = orderLineProduct(line, products);
  const productId = product?.id ?? line.productId;
  if (productId && station.excludedProductIds.includes(productId)) return false;
  if (productId && station.productIds.includes(productId)) return true;
  const category = orderLineCategory(line, products);
  if (category === null) {
    const fallback = stations.find((s) => s.id === "bar") ?? stations[0];
    return fallback?.id === station.id;
  }
  return station.categories.includes(category);
}

/**
 * Products currently On for a station, in catalog order. For a legacy
 * category-based station (e.g. the Bar/Kitchen defaults before their
 * first edit) this is the effective set the toggle form pre-checks;
 * saving that form stores exactly these ids as the explicit selection.
 */
export function stationEffectiveProductIds(station: StationConfig, products: Product[]): string[] {
  return products
    .filter((p) => !station.excludedProductIds.includes(p.id)
      && (station.productIds.includes(p.id) || station.categories.includes(p.category)))
    .map((p) => p.id);
}

/** Apply an On/Off toggle to a selection (single product or the All checkbox). */
export function toggleStationProductSelection(selectedIds: string[], productIds: string[], on: boolean): string[] {
  const selected = new Set(selectedIds);
  for (const id of productIds) { if (on) selected.add(id); else selected.delete(id); }
  return [...selected];
}

/** Which stations must prepare this order (ids, in configured order). */
export function orderStations(order: Pick<Order, "lines">, products: Product[], stations: StationConfig[] = getStations()): string[] {
  return stations
    .filter((station) => order.lines.some((line) => lineMatchesStation(line, products, station, stations)))
    .map((station) => station.id);
}

/** When this station finished the ticket, if it has. Legacy Done orders count as finished everywhere. */
export function stationDoneAt(order: Order, station: string): number | undefined {
  const at = normalizeStationDone(order)[station];
  if (at !== undefined) return at;
  if (normalizeOrderStatus(order.status) === "Done") return order.paidAt ?? order.createdAt;
  return undefined;
}

export const isStationDone = (order: Order, station: string) => stationDoneAt(order, station) !== undefined;

/** Overall status: Done once every station with lines has finished. */
export function deriveOrderStatus(order: Order, products: Product[], stations: StationConfig[] = getStations()): OrderStatus {
  const needed = orderStations(order, products, stations);
  // Lines matching no station (e.g. Retail-only) don't block Done; the
  // cashier finishes them from Active Orders, which stamps the status.
  if (!needed.length) return normalizeOrderStatus(order.status);
  return needed.every((station) => isStationDone(order, station)) ? "Done" : "Pending";
}
export const roundMoney = (n: number) => Math.round(n * 100) / 100;

export function normalizeSplitPayments(total: number, payments: PaymentSplit[]) {
  if (payments.length < 2) throw new Error("Split payment requires at least two payment methods.");
  const expected = roundMoney(total);
  const normalized: PaymentSplit[] = payments.map((p) => {
    const method = p.method.trim();
    const amount = roundMoney(p.amount);
    if (!method || !Number.isFinite(amount) || amount <= 0) throw new Error("Each split payment needs a method and an amount greater than 0.");
    if (method.toLowerCase() === "cash") {
      const tendered = roundMoney(p.tendered ?? amount);
      if (!Number.isFinite(tendered) || tendered < amount) throw new Error("Insufficient cash tendered.");
      return { method, amount, tendered, change: roundMoney(tendered - amount) };
    }
    return { method, amount, tendered: amount, change: 0 };
  });
  const sum = roundMoney(normalized.reduce((s, p) => s + p.amount, 0));
  if (Math.abs(sum - expected) > 0.005) throw new Error("Split payment amounts must equal the order total.");
  const hasCash = normalized.some((p) => p.method.toLowerCase() === "cash");
  const hasCard = normalized.some((p) => p.method.toLowerCase() === "card");
  const method = normalized.length === 2 && hasCash && hasCard ? SPLIT_CASH_CARD : normalized.map((p) => p.method).join(" + ");
  const tendered = roundMoney(normalized.reduce((s, p) => s + (p.tendered ?? p.amount), 0));
  const change = roundMoney(normalized.reduce((s, p) => s + (p.change ?? 0), 0));
  return { payments: normalized, method, tendered, change };
}

export function orderPaymentBreakdown(order: Pick<Order, "payments" | "method" | "total" | "tendered" | "change">): PaymentSplit[] {
  if (order.payments && order.payments.length > 0) return order.payments;
  return [{ method: order.method, amount: order.total, tendered: order.tendered, change: order.change }];
}

export function paymentsByMethod(orders: Order[]): { method: string; amount: number }[] {
  const totals = new Map<string, number>();
  for (const order of orders) {
    for (const part of orderPaymentBreakdown(order)) {
      totals.set(part.method, roundMoney((totals.get(part.method) ?? 0) + part.amount));
    }
  }
  return Array.from(totals, ([method, amount]) => ({ method, amount }));
}

/**
 * Order of operations (both VAT modes): menu subtotal -> senior/PWD discount
 * (20% of subtotal) -> VAT.
 * - VAT excluded (default): VAT is added on top of the discounted subtotal.
 * - VAT included: menu prices are final, so the discounted amount IS the
 *   total and the VAT portion is extracted from it: total - total/(1+rate).
 * `net` is the VAT-exclusive amount after discount (total - tax).
 * VAT always applies per POS Settings (rate + included/excluded); there is
 * no per-order VAT toggle on the Cashier screen.
 */
export function computeTotals(cart: CartLine[], discountOn: boolean, vatRate: number = TAX_RATE, vatIncluded = false) {
  const subtotal = cart.reduce((s, l) => s + lineUnitPrice(l) * l.qty, 0);
  const discount = discountOn ? subtotal * DISCOUNT_RATE : 0;
  const discounted = subtotal - discount;
  let tax = 0;
  let total: number;
  if (vatIncluded) {
    total = roundMoney(discounted);
    tax = vatRate > 0 ? roundMoney(total - total / (1 + vatRate)) : 0;
  } else {
    tax = discounted * vatRate;
    total = roundMoney(discounted + tax);
  }
  return { subtotal, discount, tax, net: roundMoney(total - tax), total, items: cart.reduce((s, l) => s + l.qty, 0) };
}

/** Pre-discount, pre-tax (net) subtotal of a recorded order, for gross-sales reports. */
export function orderNetSubtotal(order: Pick<Order, "subtotal" | "tax" | "taxRate" | "taxIncluded">): number {
  if (order.taxIncluded && order.tax > 0 && order.taxRate && order.taxRate > 0) {
    return roundMoney(order.subtotal / (1 + order.taxRate));
  }
  return order.subtotal;
}

export const peso = (n: number, currency: Currency = state.settings.currency) => {
  const prefix = currency === "USD" ? "$" : currency === "SAR" ? "SAR " : "₱";
  return prefix + n.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};
export const validAdminPin = (pin: string) => /^\d{4}$/.test(pin) && pin === "1234";
export const dayKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
export function salesForDate(orders: Order[], date: Date) {
  // Unpaid advance orders are excluded from sales reports until payment is collected.
  const transactions = orders.filter((o) => !isUnpaidOrder(o) && dayKey(new Date(o.paidAt ?? o.createdAt)) === dayKey(date));
  return { transactions, count: transactions.length, gross: roundMoney(transactions.reduce((s, o) => s + orderNetSubtotal(o), 0)), net: transactions.reduce((s, o) => s + o.total, 0) };
}

export const pos = {
  hydrate() {
    if (hydrated || typeof window === "undefined") return;
    hydrated = true;
    try {
      const saved = readStoredPosSnapshot();
      if (saved) set(saved);
    } catch { set({ storageError: true }); }
  },
  setLanguage: (language: Language) => { if (isLanguage(language)) set({ language }); },
  updateStore: (store: StoreDetails) => set({ store }),
  updateSettings: (settings: PosSettings) => {
    const merged: PosSettings = {
      ...state.settings,
      ...settings,
      currency: isCurrency(settings.currency) ? settings.currency : state.settings.currency,
      vatRate: getVatRate(settings.vatRate !== undefined ? settings : state.settings),
      vatIncluded: settings.vatIncluded !== undefined ? settings.vatIncluded === true : getVatIncluded(state.settings),
      specialRequests: Array.isArray(settings.specialRequests) ? settings.specialRequests : getSpecialRequests(state.settings),
      stations: settings.stations !== undefined ? (normalizeStations(settings.stations) ?? []) : getStations(state.settings),
      useStoreLogoAsAppLogo: settings.useStoreLogoAsAppLogo !== undefined ? settings.useStoreLogoAsAppLogo === true : state.settings.useStoreLogoAsAppLogo === true,
      localPairingCode: settings.localPairingCode !== undefined ? settings.localPairingCode : state.settings.localPairingCode,
    };
    set({ settings: merged, discountOn: merged.itemDiscounts && state.discountOn });
  },
  /** Set/regenerate the local-connection pairing code (syncs via settings). */
  setLocalPairingCode(code: string) {
    if (!/^\d{6}$/.test(code) || state.settings.localPairingCode === code) return;
    set({ settings: { ...state.settings, localPairingCode: code } });
  },
  /** Toggle applies immediately (no Save step) and syncs via settings. */
  setUseStoreLogoAsAppLogo(enabled: boolean) {
    if ((state.settings.useStoreLogoAsAppLogo === true) === enabled) return;
    set({ settings: { ...state.settings, useStoreLogoAsAppLogo: enabled } });
  },
  /**
   * Apply an uploaded store logo. Uploading is the owner's signal that
   * this logo should brand the app, so a non-empty logo also turns the
   * "Use uploaded logo as app logo" toggle ON in the same atomic change
   * (one cloud settings patch carries logo + toggle together). Removing
   * the logo leaves the toggle as-is; the bundled default shows again.
   */
  applyStoreLogo(logo: string) {
    set({
      store: { ...state.store, logo },
      settings: logo.trim()
        ? { ...state.settings, useStoreLogoAsAppLogo: true }
        : state.settings,
    });
  },
  /** Replace the whole station list (Admin -> Stations). Synced via settings. */
  setStations(stations: StationConfig[]) {
    set({ settings: { ...state.settings, stations: normalizeStations(stations) ?? [] } });
  },
  addStation(name: string, productIds: string[] = []): StationConfig | null {
    return pos.saveStation(name, productIds);
  },
  /**
   * One save from the Admin -> Stations form: name + On product toggles
   * together. Writes the explicit product selection (no categories or
   * exclusions), so only On products appear on the station. Pass an id
   * to edit an existing station in place.
   */
  saveStation(name: string, productIds: string[], id?: string): StationConfig | null {
    const clean = name.trim();
    if (!clean) return null;
    const stations = getStations(state.settings);
    const existing = id ? stations.find((s) => s.id === id) : undefined;
    if (id && !existing) return null;
    const station: StationConfig = {
      id: existing?.id ?? crypto.randomUUID(),
      name: clean,
      categories: [],
      productIds: [...new Set(productIds.filter((pid) => typeof pid === "string" && pid.length > 0))],
      excludedProductIds: [],
    };
    pos.setStations(existing ? stations.map((s) => (s.id === station.id ? station : s)) : [...stations, station]);
    return station;
  },
  updateStation(id: string, patch: Partial<Omit<StationConfig, "id">>) {
    pos.setStations(getStations(state.settings).map((s) => (s.id === id ? { ...s, ...patch, id } : s)));
  },
  deleteStation(id: string) {
    pos.setStations(getStations(state.settings).filter((s) => s.id !== id));
  },
  saveProduct(product: Product) {
    const isNew = !state.products.some((p) => p.id === product.id);
    const products = isNew ? [...state.products, product] : state.products.map((p) => p.id === product.id ? product : p);
    // A brand-new product starts Off on every station: freeze any legacy
    // category-based station to its current effective On products first,
    // so the new product is not auto-included by its category.
    const stations = isNew
      ? getStations(state.settings).map((s) => s.categories.length || s.excludedProductIds.length
        ? { ...s, categories: [], excludedProductIds: [], productIds: stationEffectiveProductIds(s, state.products) }
        : s)
      : getStations(state.settings);
    set({ products, cart: state.cart.flatMap((l) => l.product.id !== product.id ? [l] : product.stock > 0 ? [{ ...l, product, qty: Math.min(l.qty, product.stock) }] : []), ...(isNew ? { settings: { ...state.settings, stations } } : {}) });
  },
  deleteProduct(id: string) {
    const stations = getStations(state.settings).map((s) => ({
      ...s,
      productIds: s.productIds.filter((pid) => pid !== id),
      excludedProductIds: s.excludedProductIds.filter((pid) => pid !== id),
    }));
    set({ products: state.products.filter((p) => p.id !== id), cart: state.cart.filter((l) => l.product.id !== id), held: state.held.map((h) => ({ ...h, lines: h.lines.filter((l) => l.product.id !== id) })).filter((h) => h.lines.length > 0), settings: { ...state.settings, stations } });
  },
  addPerson(kind: "staff" | "customers", name: string, contact: string) { set({ [kind]: [...state[kind], { id: crypto.randomUUID(), name, contact }] }); },
  removePerson(kind: "staff" | "customers", id: string) { set({ [kind]: state[kind].filter((p) => p.id !== id) }); },
  closeDay(date: Date) { const key = dayKey(date); if (!state.closedDays.includes(key)) set({ closedDays: [...state.closedDays, key] }); },
  setProducts: (products: Product[]) => set({ products }),
  // Apply a prepared client seed (products + store + settings) in one state
  // change so cloud sync commits it as a single patch.
  applyClientSeed: (seed: Partial<Pick<State, "products" | "store" | "settings">>) => set(seed),
  setConnected: (connected: boolean) => set({ connected }),
  add(product: Product) {
    const line = state.cart.find((l) => l.product.id === product.id);
    if ((line?.qty ?? 0) >= product.stock) return false;
    set({ cart: line ? state.cart.map((l) => (l === line ? { ...l, qty: l.qty + 1 } : l)) : [...state.cart, { product, qty: 1 }] });
    return true;
  },
  setQty(id: string, qty: number) {
    set({ cart: state.cart.flatMap((l) => (l.product.id !== id ? [l] : qty <= 0 ? [] : [{ ...l, qty: Math.min(qty, l.product.stock) }])) });
  },
  remove: (id: string) => set({ cart: state.cart.filter((l) => l.product.id !== id) }),
  setOrderType: (orderType: OrderType) => { if (isOrderType(orderType)) set({ orderType }); },
  setPagerNumber: (pagerNumber: string) => set({ pagerNumber }),
  setItemNote: (id: string, note: string) => set({
    cart: state.cart.map((l) => {
      if (l.product.id !== id) return l;
      const next: CartLine = { product: l.product, qty: l.qty };
      if (l.addons?.length) next.addons = l.addons;
      if (note) next.note = note;
      return next;
    }),
  }),
  setItemRequest(id: string, addons: SpecialRequestPreset[], note: string) {
    const cleanAddons = addons
      .filter((a) => a.label.trim().length > 0)
      .map((a) => ({ id: a.id, label: a.label.trim(), price: Math.max(0, Number(a.price) || 0) }));
    const cleanNote = note.trim();
    set({
      cart: state.cart.map((l) => {
        if (l.product.id !== id) return l;
        const next: CartLine = { product: l.product, qty: l.qty };
        if (cleanAddons.length) next.addons = cleanAddons;
        if (cleanNote) next.note = cleanNote;
        return next;
      }),
    });
  },
  clear: () => set({ cart: [], discountOn: false, orderType: null, pagerNumber: "" }),
  toggleDiscount: () => { if (state.settings.itemDiscounts) set({ discountOn: !state.discountOn }); },
  hold() {
    if (!state.cart.length) return;
    set({ held: [{ id: crypto.randomUUID(), lines: state.cart, at: Date.now(), orderType: state.orderType, pagerNumber: state.pagerNumber }, ...state.held], cart: [], orderType: null, pagerNumber: "" });
  },
  recall(id: string) {
    const h = state.held.find((x) => x.id === id); if (!h) return;
    set({ cart: h.lines.flatMap((l) => { const product = state.products.find((p) => p.id === l.product.id); return product && product.stock > 0 ? [{ ...l, product, qty: Math.min(l.qty, product.stock) }] : []; }), orderType: isOrderType(h.orderType) ? h.orderType : null, pagerNumber: h.pagerNumber ?? "", held: state.held.filter((x) => x.id !== id) });
  },
  checkout(method: PaymentMethod, tendered: number, payments?: PaymentSplit[]): Order {
    if (!state.activeShift) throw new Error("Open a shift before taking orders.");
    if (!isOrderType(state.orderType)) throw new Error("Select an order type before checkout.");
    const vatRate = getVatRate();
    const vatIncluded = getVatIncluded();
    const t = computeTotals(state.cart, state.discountOn, vatRate, vatIncluded);
    const split = payments && payments.length > 0 ? normalizeSplitPayments(t.total, payments) : null;
    const order: Order = {
      id: crypto.randomUUID(), number: state.nextNumber,
      lines: state.cart.map((l) => ({
        name: l.product.name, qty: l.qty, price: lineUnitPrice(l), productId: l.product.id, category: l.product.category,
        ...(l.addons?.length ? { addons: l.addons } : {}),
        ...(l.note?.trim() ? { note: l.note.trim() } : {}),
      })),
      orderType: state.orderType, ...(state.pagerNumber.trim() ? { pagerNumber: state.pagerNumber.trim() } : {}),
      subtotal: t.subtotal, discount: t.discount, tax: t.tax, taxRate: vatRate, taxIncluded: vatIncluded, total: t.total,
      method: split ? split.method : method,
      tendered: split ? split.tendered : (method.toLowerCase() === "cash" ? tendered : t.total),
      change: split ? split.change : (method.toLowerCase() === "cash" ? roundMoney(Math.max(0, tendered - t.total)) : 0),
      ...(split ? { payments: split.payments } : {}),
      ...(state.activeShift ? { shiftId: state.activeShift.id } : {}),
      paymentStatus: "Paid", status: "Pending", createdAt: Date.now(), currency: state.settings.currency,
    };
    const sold = new Map(state.cart.map((l) => [l.product.id, l.qty]));
    set({
      orders: [order, ...state.orders], nextNumber: state.nextNumber + 1, cart: [], discountOn: false, orderType: null, pagerNumber: "",
      products: state.products.map((p) => ({ ...p, stock: p.stock - (sold.get(p.id) ?? 0) })),
    });
    if (!persistence) postOrder(order).catch(() => set({ connected: false }));
    return order;
  },
  sendToKitchen(): Order {
    if (!state.activeShift) throw new Error("Open a shift before taking orders.");
    if (!state.cart.length) throw new Error("Add items before sending to kitchen.");
    if (!isOrderType(state.orderType)) throw new Error("Select an order type before sending to kitchen.");
    const vatRate = getVatRate();
    const vatIncluded = getVatIncluded();
    const t = computeTotals(state.cart, state.discountOn, vatRate, vatIncluded);
    const order: Order = {
      id: crypto.randomUUID(), number: state.nextNumber,
      lines: state.cart.map((l) => ({
        name: l.product.name, qty: l.qty, price: lineUnitPrice(l), productId: l.product.id, category: l.product.category,
        ...(l.addons?.length ? { addons: l.addons } : {}),
        ...(l.note?.trim() ? { note: l.note.trim() } : {}),
      })),
      orderType: state.orderType, ...(state.pagerNumber.trim() ? { pagerNumber: state.pagerNumber.trim() } : {}),
      subtotal: t.subtotal, discount: t.discount, tax: t.tax, taxRate: vatRate, taxIncluded: vatIncluded, total: t.total,
      method: "Unpaid", tendered: 0, change: 0, paymentStatus: "Unpaid",
      ...(state.activeShift ? { shiftId: state.activeShift.id } : {}),
      status: "Pending", createdAt: Date.now(), currency: state.settings.currency,
    };
    const sold = new Map(state.cart.map((l) => [l.product.id, l.qty]));
    set({
      orders: [order, ...state.orders], nextNumber: state.nextNumber + 1, cart: [], discountOn: false, orderType: null, pagerNumber: "",
      products: state.products.map((p) => ({ ...p, stock: p.stock - (sold.get(p.id) ?? 0) })),
    });
    if (!persistence) postOrder(order).catch(() => set({ connected: false }));
    return order;
  },
  settleOrder(id: string, method: PaymentMethod, tendered: number, payments?: PaymentSplit[]): Order {
    if (!state.activeShift) throw new Error("Open a shift before taking orders.");
    const target = state.orders.find((o) => o.id === id);
    if (!target || target.paymentStatus !== "Unpaid") throw new Error("Order not found or already paid.");
    const split = payments && payments.length > 0 ? normalizeSplitPayments(target.total, payments) : null;
    const isCash = !split && method.toLowerCase() === "cash";
    if (isCash && tendered < target.total) throw new Error("Insufficient cash tendered.");
    const settled: Order = {
      ...target,
      paymentStatus: "Paid",
      method: split ? split.method : method,
      tendered: split ? split.tendered : (isCash ? tendered : target.total),
      change: split ? split.change : (isCash ? roundMoney(Math.max(0, tendered - target.total)) : 0),
      ...(split ? { payments: split.payments } : {}),
      ...(state.activeShift ? { shiftId: state.activeShift.id } : {}),
      paidAt: Date.now(),
    };
    set({ orders: state.orders.map((o) => (o.id === id ? settled : o)) });
    return settled;
  },
  openShift(cashierName: string, openingFloat: number): Shift {
    if (state.activeShift) throw new Error("A shift is already open.");
    const name = cashierName.trim();
    if (!name) throw new Error("Cashier name is required.");
    if (!Number.isFinite(openingFloat) || openingFloat < 0) throw new Error("Opening float must be 0 or higher.");
    const shift: Shift = {
      id: crypto.randomUUID(),
      cashierName: name,
      currency: state.settings.currency,
      openedAt: Date.now(),
      openingFloat: roundMoney(openingFloat),
      movements: [],
    };
    set({ activeShift: shift });
    return shift;
  },
  recordCashMovement(type: CashMovementType, amount: number, reason: string): CashDrawerMovement {
    if (!state.activeShift) throw new Error("Open a shift before recording cash drawer movements.");
    if (!Number.isFinite(amount) || amount <= 0) throw new Error("Amount must be greater than 0.");
    const cleanReason = reason.trim();
    if (!cleanReason) throw new Error("Enter a reason for the cash movement.");
    const movement: CashDrawerMovement = {
      id: crypto.randomUUID(),
      type,
      amount: roundMoney(amount),
      reason: cleanReason,
      at: Date.now(),
    };
    set({ activeShift: { ...state.activeShift, movements: [...state.activeShift.movements, movement] } });
    return movement;
  },
  closeShift(countedCash: number): Shift {
    if (!state.activeShift) throw new Error("No active shift to close.");
    if (!Number.isFinite(countedCash) || countedCash < 0) throw new Error("Counted cash must be 0 or higher.");
    const summary = computeShiftSummary(state.activeShift, state.orders);
    const counted = roundMoney(countedCash);
    const discrepancy = roundMoney(counted - summary.expectedCash);
    const closed: Shift = {
      ...state.activeShift,
      closedAt: Date.now(),
      summary,
      countedCash: counted,
      discrepancy,
    };
    set({ activeShift: null, shifts: [closed, ...state.shifts] });
    return closed;
  },
  /**
   * One "Mark Ready" tap finishes this station's ticket: it leaves that
   * station's rail for its History. Other stations' tickets (mixed
   * orders) are untouched; overall status turns Done when all stations
   * with lines have finished. "all" (cashier Active Orders) finishes
   * every station, including orders whose lines match no station.
   */
  markReady(id: string, station: string, at: number = Date.now()) {
    const o = state.orders.find((x) => x.id === id); if (!o) return;
    const stations = getStations(state.settings);
    const needed = orderStations(o, state.products, stations);
    const targets = station === "all" ? (needed.length ? needed : stations.map((s) => s.id)) : [station];
    if (targets.length && targets.every((s) => isStationDone(o, s)) && normalizeOrderStatus(o.status) === "Done") return;
    const stationDone = normalizeStationDone(o);
    for (const s of targets) if (stationDone[s] === undefined) stationDone[s] = at;
    const next: Order = { ...o, stationDone, barDoneAt: stationDone["bar"], kitchenDoneAt: stationDone["kitchen"] };
    next.status = station === "all" && !needed.length ? "Done" : deriveOrderStatus(next, state.products, stations);
    set({ orders: state.orders.map((x) => (x.id === id ? next : x)) });
    if (!persistence) patchOrderStatus(id, next.status).catch(() => {});
  },
  /**
   * Recall a finished ticket from a station's History back to its rail
   * (e.g. it was marked ready unintentionally). Only that station is
   * reopened; a legacy Done order's other stations stay finished.
   * "all" reopens every station.
   */
  recallStationTicket(id: string, station: string) {
    const o = state.orders.find((x) => x.id === id); if (!o) return;
    const stations = getStations(state.settings);
    if (station !== "all" && !isStationDone(o, station)) return;
    if (station === "all" && normalizeOrderStatus(o.status) !== "Done" && !Object.keys(normalizeStationDone(o)).length) return;
    const stationDone = normalizeStationDone(o);
    // Materialize legacy completion so recalling one station does not
    // silently reopen the others.
    if (normalizeOrderStatus(o.status) === "Done") {
      const legacyAt = o.paidAt ?? o.createdAt;
      for (const s of orderStations(o, state.products, stations)) {
        if (stationDone[s] === undefined) stationDone[s] = legacyAt;
      }
    }
    if (station === "all") {
      for (const key of Object.keys(stationDone)) delete stationDone[key];
    } else {
      delete stationDone[station];
    }
    const next: Order = { ...o, status: "Pending", stationDone, barDoneAt: stationDone["bar"], kitchenDoneAt: stationDone["kitchen"] };
    set({ orders: state.orders.map((x) => (x.id === id ? next : x)) });
    if (!persistence) patchOrderStatus(id, next.status).catch(() => {});
  },
  restock(id: string, delta: number) {
    set({ products: state.products.map((p) => (p.id === id ? { ...p, stock: Math.max(0, p.stock + delta) } : p)) });
  },
};

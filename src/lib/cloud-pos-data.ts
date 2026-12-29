import type { Database } from "@/integrations/supabase/types";
import {
  emptyPosState,
  getSpecialRequests,
  getStations,
  getVatIncluded,
  getVatRate,
  isCurrency,
  isOrderType,
  normalizeOrderStatus,
  normalizeStationDone,
  normalizeStations,
  type CartLine,
  type Category,
  type Currency,
  type Order,
  type OrderLine,
  type PaymentSplit,
  type Product,
  type Shift,
  type State,
  type StoreDetails,
  type SpecialRequestPreset,
} from "./pos-store";

export type BusinessRole = Database["public"]["Enums"]["business_role"];
export type CloudPatch = {
  products?: Record<string, unknown>[];
  deleted_product_ids?: string[];
  settings?: Record<string, unknown>;
  shifts?: Record<string, unknown>[];
  orders?: Record<string, unknown>[];
};
export type PendingCloudOperation = { id: string; patch: CloudPatch; import?: boolean };

type ProductRow = Database["public"]["Tables"]["products"]["Row"];
type OrderRow = Database["public"]["Tables"]["orders"]["Row"];
type ShiftRow = Database["public"]["Tables"]["shifts"]["Row"];
type MovementRow = Database["public"]["Tables"]["cash_drawer_movements"]["Row"];
type SettingsRow = Database["public"]["Tables"]["pos_settings"]["Row"];
type BusinessRow = Database["public"]["Tables"]["businesses"]["Row"];

const categories: Category[] = ["Coffee", "Non-Coffee", "Pastries", "Meals", "Retail"];
const emptyStore = (): StoreDetails => ({ name: "", owner: "", logo: "", address: "", contact: "", instagram: "" });
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const text = (value: unknown) => typeof value === "string" ? value : "";
const iso = (value: number) => new Date(value).toISOString();
const timestamp = (value: string | null) => value ? Date.parse(value) : undefined;

export function productToCloud(product: Product): Record<string, unknown> {
  return {
    id: product.id,
    name: product.name,
    category: product.category,
    price: product.price,
    stock: product.stock,
    barcode: product.barcode || null,
    emoji: product.emoji || null,
    active: true,
  };
}

export function orderToCloud(order: Order): Record<string, unknown> {
  return {
    id: order.id,
    shift_id: order.shiftId ?? null,
    order_number: order.number,
    lines: order.lines,
    order_type: order.orderType ?? null,
    pager_number: order.pagerNumber ?? null,
    subtotal: order.subtotal,
    discount: order.discount,
    tax: order.tax,
    tax_rate: order.taxRate ?? null,
    tax_included: order.taxIncluded === true,
    total: order.total,
    currency: order.currency ?? "PHP",
    method: order.method,
    tendered: order.tendered,
    change: order.change,
    payments: order.payments ?? null,
    payment_status: order.paymentStatus ?? "Paid",
    paid_at: order.paidAt ? iso(order.paidAt) : null,
    status: normalizeOrderStatus(order.status),
    // Canonical per-station completion map; bar/kitchen columns mirror the
    // default stations for older clients.
    station_done: Object.fromEntries(
      Object.entries(normalizeStationDone(order)).map(([id, at]) => [id, iso(at)]),
    ),
    bar_done_at: normalizeStationDone(order)["bar"] ? iso(normalizeStationDone(order)["bar"]!) : null,
    kitchen_done_at: normalizeStationDone(order)["kitchen"] ? iso(normalizeStationDone(order)["kitchen"]!) : null,
    created_at: iso(order.createdAt),
  };
}

export function shiftToCloud(shift: Shift): Record<string, unknown> {
  return {
    id: shift.id,
    cashier_name: shift.cashierName,
    currency: shift.currency,
    opening_float: shift.openingFloat,
    opened_at: iso(shift.openedAt),
    closed_at: shift.closedAt ? iso(shift.closedAt) : null,
    counted_cash: shift.countedCash ?? null,
    discrepancy: shift.discrepancy ?? null,
    summary: shift.summary ?? null,
    movements: shift.movements.map((movement) => ({
      id: movement.id,
      type: movement.type,
      amount: movement.amount,
      reason: movement.reason,
      created_at: iso(movement.at),
    })),
  };
}

export function settingsToCloud(state: Pick<State, "settings" | "store">): Record<string, unknown> {
  return {
    // pos_settings.vat_rate is stored as a percent (15 = 15%).
    vat_rate: Math.round(getVatRate(state.settings) * 10000) / 100,
    vat_included: getVatIncluded(state.settings),
    item_discounts: state.settings.itemDiscounts,
    payment_options: state.settings.paymentOptions,
    special_requests: getSpecialRequests(state.settings),
    stations: getStations(state.settings),
    // useStoreLogoAsAppLogo rides inside the existing store_details jsonb,
    // so the toggle syncs to every device without a schema migration.
    store_details: { ...state.store, useStoreLogoAsAppLogo: state.settings.useStoreLogoAsAppLogo === true, ...(state.settings.localPairingCode ? { localPairingCode: state.settings.localPairingCode } : {}) },
    currency: state.settings.currency,
  };
}

function productOnlyStockChanged(previous: Product, next: Product) {
  return previous.id === next.id && previous.name === next.name && previous.category === next.category &&
    previous.price === next.price && previous.barcode === next.barcode && previous.emoji === next.emoji;
}

/** Build the smallest atomic patch. A sale deducts stock in SQL, so its local stock projection is not uploaded. */
export function buildCloudPatch(previous: State, next: State): CloudPatch {
  const previousOrders = new Map(previous.orders.map((order) => [order.id, order]));
  const hasNewOrder = next.orders.some((order) => !previousOrders.has(order.id));
  const patch: CloudPatch = {};
  const orders = next.orders.filter((order) => previousOrders.get(order.id) !== order).map(orderToCloud);
  if (orders.length) patch.orders = orders;

  if (!hasNewOrder) {
    const previousProducts = new Map(previous.products.map((product) => [product.id, product]));
    const products = next.products.filter((product) => previousProducts.get(product.id) !== product).map(productToCloud);
    const nextProductIds = new Set(next.products.map((product) => product.id));
    const deleted = previous.products.filter((product) => !nextProductIds.has(product.id)).map((product) => product.id);
    if (products.length) patch.products = products;
    if (deleted.length) patch.deleted_product_ids = deleted;
  }

  if (previous.settings !== next.settings || previous.store !== next.store) patch.settings = settingsToCloud(next);

  const previousShifts = new Map(
    [...previous.shifts, ...(previous.activeShift ? [previous.activeShift] : [])].map((shift) => [shift.id, shift]),
  );
  const nextShifts = [...next.shifts, ...(next.activeShift ? [next.activeShift] : [])];
  const shifts = nextShifts.filter((shift) => previousShifts.get(shift.id) !== shift).map(shiftToCloud);
  if (shifts.length) patch.shifts = shifts;
  return patch;
}

export function hasCloudChanges(patch: CloudPatch) {
  return Boolean(patch.products?.length || patch.deleted_product_ids?.length || patch.settings || patch.shifts?.length || patch.orders?.length);
}

/** UI feedback only; commit_pos_changes repeats every authorization check on the database. */
export function assertCloudChangeAllowed(role: BusinessRole, previous: State, next: State) {
  const previousOrderIds = new Set(previous.orders.map((order) => order.id));
  if (next.orders.some((order) => !previousOrderIds.has(order.id)) && role === "barista") {
    throw new Error("Baristas cannot create sales.");
  }
  if (previous.orders.some((order) => !next.orders.some((candidate) => candidate.id === order.id))) {
    throw new Error("Orders cannot be deleted.");
  }
  if (role === "owner" || role === "admin") return;

  if (previous.settings !== next.settings || previous.store !== next.store) {
    throw new Error("Only owners or admins may change store settings.");
  }
  if (role === "barista") {
    if (previous.products !== next.products || previous.activeShift !== next.activeShift || previous.shifts !== next.shifts) {
      throw new Error("Baristas may change preparation status only.");
    }
    if (previous.orders !== next.orders) {
      const previousById = new Map(previous.orders.map((order) => [order.id, order]));
      for (const order of next.orders) {
        const old = previousById.get(order.id);
        if (!old) throw new Error("Baristas cannot create sales.");
        const { status: _oldStatus, barDoneAt: _oldBar, kitchenDoneAt: _oldKitchen, stationDone: _oldDone, ...oldSnapshot } = old;
        const { status: _newStatus, barDoneAt: _newBar, kitchenDoneAt: _newKitchen, stationDone: _newDone, ...newSnapshot } = order;
        if (JSON.stringify(oldSnapshot) !== JSON.stringify(newSnapshot)) {
          throw new Error("Baristas may change preparation status only.");
        }
      }
    }
    return;
  }

  if (previous.products !== next.products) {
    const hasNewOrder = next.orders.some((order) => !previousOrderIds.has(order.id));
    const previousById = new Map(previous.products.map((product) => [product.id, product]));
    const validSaleProjection = hasNewOrder && previous.products.length === next.products.length && next.products.every((product) => {
      const old = previousById.get(product.id);
      return Boolean(old && productOnlyStockChanged(old, product));
    });
    if (!validSaleProjection) throw new Error("Only owners or admins may change the catalog.");
  }
}

function parseOrderLines(value: unknown): OrderLine[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((line) => {
    if (!isRecord(line) || typeof line["name"] !== "string" || typeof line["qty"] !== "number" || typeof line["price"] !== "number") return [];
    return [line as unknown as OrderLine];
  });
}

function productFromCloud(row: ProductRow): Product {
  return {
    id: row.id,
    name: row.name,
    category: categories.includes(row.category as Category) ? row.category as Category : "Retail",
    price: Number(row.price),
    stock: row.stock,
    barcode: row.barcode ?? "",
    emoji: row.emoji ?? "🛍️",
  };
}

function orderFromCloud(row: OrderRow): Order {
  const currency = isCurrency(row.currency) ? row.currency : "SAR";
  const paidAt = timestamp(row.paid_at);
  const payments = Array.isArray(row.payments) ? row.payments as unknown as PaymentSplit[] : undefined;
  return {
    id: row.id,
    number: row.order_number,
    lines: parseOrderLines(row.lines),
    orderType: isOrderType(row.order_type) ? row.order_type : null,
    ...(row.pager_number ? { pagerNumber: row.pager_number } : {}),
    subtotal: Number(row.subtotal),
    discount: Number(row.discount),
    tax: Number(row.tax),
    ...(row.tax_rate !== null ? { taxRate: Number(row.tax_rate) } : {}),
    taxIncluded: (row as { tax_included?: boolean | null }).tax_included === true,
    total: Number(row.total),
    method: row.method ?? (row.payment_status === "Unpaid" ? "Unpaid" : "Cash"),
    tendered: Number(row.tendered),
    change: Number(row.change),
    ...(payments ? { payments } : {}),
    paymentStatus: row.payment_status === "Unpaid" ? "Unpaid" : "Paid",
    ...(paidAt !== undefined ? { paidAt } : {}),
    ...(row.shift_id ? { shiftId: row.shift_id } : {}),
    status: normalizeOrderStatus(row.status),
    // Pre-migration rows have no station timestamps; legacy Done orders
    // still read as finished via status (see stationDoneAt). The
    // station_done map is canonical; bar/kitchen columns backfill it.
    ...(() => {
      const raw = (row as { station_done?: unknown }).station_done;
      const fromMap: Record<string, number> = {};
      if (isRecord(raw)) {
        for (const [id, value] of Object.entries(raw)) {
          const at = typeof value === "string" ? timestamp(value) : undefined;
          if (id && at !== undefined) fromMap[id] = at;
        }
      }
      const stationDone = normalizeStationDone({
        stationDone: fromMap,
        barDoneAt: timestamp((row as { bar_done_at?: string | null }).bar_done_at ?? null),
        kitchenDoneAt: timestamp((row as { kitchen_done_at?: string | null }).kitchen_done_at ?? null),
      });
      return {
        stationDone,
        ...(stationDone["bar"] !== undefined ? { barDoneAt: stationDone["bar"] } : {}),
        ...(stationDone["kitchen"] !== undefined ? { kitchenDoneAt: stationDone["kitchen"] } : {}),
      };
    })(),
    createdAt: timestamp(row.created_at) ?? Date.now(),
    currency,
  };
}

export type CloudSnapshotInput = {
  business: BusinessRow;
  settings: SettingsRow | null;
  products: ProductRow[];
  orders: OrderRow[];
  shifts: ShiftRow[];
  movements: MovementRow[];
  revision: number;
  userId: string;
};

export function cloudRowsToSnapshot(input: CloudSnapshotInput): Partial<State> {
  const defaults = emptyPosState();
  const details = isRecord(input.settings?.store_details) ? input.settings.store_details : {};
  const store: StoreDetails = {
    ...emptyStore(),
    name: text(details["name"]) || input.business.name,
    owner: text(details["owner"]), logo: text(details["logo"]), address: text(details["address"]),
    contact: text(details["contact"]), instagram: text(details["instagram"]),
  };
  const settingsCurrency = (input.settings as { currency?: string } | null)?.currency;
  const currency = isCurrency(settingsCurrency) ? settingsCurrency : isCurrency(input.business.currency) ? input.business.currency : defaults.settings.currency;
  const paymentOptions = input.settings?.payment_options?.length ? input.settings.payment_options : defaults.settings.paymentOptions;
  const settings: State["settings"] = {
    itemDiscounts: input.settings?.item_discounts ?? defaults.settings.itemDiscounts,
    currency,
    paymentOptions,
    // DB stores vat_rate as a percent; convert back to a fraction.
    vatRate: getVatRate(input.settings ? { vatRate: input.settings.vat_rate > 1 ? input.settings.vat_rate / 100 : input.settings.vat_rate } : {}),
    vatIncluded: (input.settings as { vat_included?: boolean | null } | null)?.vat_included === true,
    specialRequests: Array.isArray(input.settings?.special_requests)
      ? getSpecialRequests({ specialRequests: input.settings.special_requests as unknown as SpecialRequestPreset[] })
      : getSpecialRequests(defaults.settings),
    // null/missing stations (pre-migration) = Bar/Kitchen defaults;
    // an explicit [] means the client deleted every station.
    stations: normalizeStations((input.settings as { stations?: unknown } | null)?.stations)
      ?? getStations(defaults.settings),
    useStoreLogoAsAppLogo: details["useStoreLogoAsAppLogo"] === true,
    ...(typeof details["localPairingCode"] === "string" && /^\d{6}$/.test(details["localPairingCode"]) ? { localPairingCode: details["localPairingCode"] } : {}),
  };
  const orders = input.orders.map(orderFromCloud);
  const movementsByShift = new Map<string, MovementRow[]>();
  for (const movement of input.movements) {
    movementsByShift.set(movement.shift_id, [...(movementsByShift.get(movement.shift_id) ?? []), movement]);
  }
  let activeShift: Shift | null = null;
  const shifts: Shift[] = [];
  for (const row of input.shifts) {
    const closedAt = timestamp(row.closed_at);
    const shift: Shift = {
      id: row.id,
      cashierName: row.cashier_name,
      currency: isCurrency(row.currency) ? row.currency : currency,
      openedAt: timestamp(row.opened_at) ?? Date.now(),
      openingFloat: Number(row.opening_float),
      movements: (movementsByShift.get(row.id) ?? []).map((movement) => ({
        id: movement.id,
        type: movement.type === "in" ? "in" : "out",
        amount: Number(movement.amount),
        reason: movement.reason,
        at: timestamp(movement.created_at) ?? Date.now(),
      })),
      ...(closedAt !== undefined ? { closedAt } : {}),
      ...(row.counted_cash !== null ? { countedCash: Number(row.counted_cash) } : {}),
      ...(row.discrepancy !== null ? { discrepancy: Number(row.discrepancy) } : {}),
      ...(isRecord(row.summary) ? { summary: row.summary as unknown as NonNullable<Shift["summary"]> } : {}),
    };
    if (!shift.closedAt && row.cashier_user_id === input.userId && !activeShift) activeShift = shift;
    if (shift.closedAt) shifts.push(shift);
  }
  return {
    products: input.products.filter((product) => product.active).map(productFromCloud),
    orders,
    store,
    settings,
    activeShift,
    shifts,
    nextNumber: Math.max(100, ...orders.map((order) => order.number)) + 1,
  };
}

/** Import is explicit and only accepted by SQL for an empty business. All IDs are remapped to portable UUIDs. */
export function prepareLocalImport(local: Partial<State>, createId: () => string = crypto.randomUUID): CloudPatch {
  const products = Array.isArray(local.products) ? local.products : [];
  const orders = Array.isArray(local.orders) ? local.orders : [];
  const localShifts = [...(Array.isArray(local.shifts) ? local.shifts : []), ...(local.activeShift ? [local.activeShift] : [])];
  const productIds = new Map(products.map((product) => [product.id, createId()]));
  const shiftIds = new Map(localShifts.map((shift) => [shift.id, createId()]));
  const productByName = new Map(products.map((product) => [product.name, product.id]));
  const importedOrders = orders.map((order) => {
    const mappedShiftId = order.shiftId ? shiftIds.get(order.shiftId) : undefined;
    const { shiftId: _oldShiftId, ...orderWithoutShift } = order;
    return {
      ...orderWithoutShift,
      id: createId(),
      ...(mappedShiftId ? { shiftId: mappedShiftId } : {}),
      lines: order.lines.map((line) => {
        const oldProductId = line.productId ?? productByName.get(line.name);
        const productId = oldProductId ? productIds.get(oldProductId) : undefined;
        return { ...line, ...(productId ? { productId } : {}) };
      }),
    };
  });
  const importedShifts = localShifts.map((shift) => ({
    ...shift,
    id: shiftIds.get(shift.id) ?? createId(),
    movements: shift.movements.map((movement) => ({ ...movement, id: createId() })),
  }));
  const base = emptyPosState();
  const localSettings = local.settings ?? base.settings;
  const remapIds = (ids: string[]) =>
    ids.flatMap((id) => { const mapped = productIds.get(id); return mapped ? [mapped] : []; });
  const stateForSettings = {
    settings: {
      ...localSettings,
      stations: getStations(localSettings).map((station) => ({
        ...station,
        productIds: remapIds(station.productIds),
        excludedProductIds: remapIds(station.excludedProductIds),
      })),
    },
    store: local.store ?? { ...base.store, name: "Alanzalon Coffee" },
  };
  return {
    products: products.map((product) => productToCloud({ ...product, id: productIds.get(product.id) ?? createId() })),
    settings: settingsToCloud(stateForSettings),
    shifts: importedShifts.map(shiftToCloud),
    orders: importedOrders.map(orderToCloud),
  };
}

export function localDataSummary(local: Partial<State> | null) {
  return {
    products: local?.products?.length ?? 0,
    orders: local?.orders?.length ?? 0,
    shifts: (local?.shifts?.length ?? 0) + (local?.activeShift ? 1 : 0),
  };
}

export function cloudDeviceStorageKey(userId: string, businessId: string) {
  return `alanzalon-pos-cloud-${userId}-${businessId}`;
}
export function cloudQueueStorageKey(userId: string, businessId: string) {
  return `${cloudDeviceStorageKey(userId, businessId)}-queue`;
}

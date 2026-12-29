import type { Currency, Order } from "./pos-store";

export type CashMovementType = "in" | "out";

export interface CashDrawerMovement {
  id: string;
  type: CashMovementType;
  amount: number;
  reason: string;
  at: number;
}

export interface ShiftSummary {
  orderCount: number;
  grossSales: number;
  totalDiscount: number;
  totalTax: number;
  totalSales: number;
  cashSales: number;
  nonCashSales: number;
  cashIn: number;
  cashOut: number;
  expectedCash: number;
  paymentBreakdown: { method: string; amount: number }[];
}

export interface Shift {
  id: string;
  cashierName: string;
  currency: Currency;
  openedAt: number;
  closedAt?: number;
  openingFloat: number;
  movements: CashDrawerMovement[];
  summary?: ShiftSummary;
  countedCash?: number;
  discrepancy?: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function computeShiftSummary(shift: Shift, orders: Order[]): ShiftSummary {
  const shiftOrders = orders.filter(
    (o) => o.paymentStatus !== "Unpaid" && o.shiftId === shift.id && (o.currency ?? "PHP") === shift.currency,
  );
  const totals = new Map<string, number>();
  for (const order of shiftOrders) {
    const parts = order.payments && order.payments.length > 0
      ? order.payments
      : [{ method: order.method, amount: order.total }];
    for (const part of parts) {
      totals.set(part.method, round2((totals.get(part.method) ?? 0) + part.amount));
    }
  }
  const paymentBreakdown = Array.from(totals, ([method, amount]) => ({ method, amount }));
  const cashSales = round2(
    paymentBreakdown.filter((p) => p.method.toLowerCase() === "cash").reduce((s, p) => s + p.amount, 0),
  );
  const nonCashSales = round2(
    paymentBreakdown.filter((p) => p.method.toLowerCase() !== "cash").reduce((s, p) => s + p.amount, 0),
  );
  const cashIn = round2(shift.movements.filter((m) => m.type === "in").reduce((s, m) => s + m.amount, 0));
  const cashOut = round2(shift.movements.filter((m) => m.type === "out").reduce((s, m) => s + m.amount, 0));
  const expectedCash = round2(shift.openingFloat + cashSales + cashIn - cashOut);
  // Gross is pre-discount, pre-tax: for VAT-inclusive orders the recorded
  // subtotal already contains VAT, so strip it out instead of double-counting.
  const grossSales = round2(shiftOrders.reduce((s, o) => s + (o.taxIncluded && o.tax > 0 && o.taxRate ? o.subtotal / (1 + o.taxRate) : o.subtotal), 0));
  const totalDiscount = round2(shiftOrders.reduce((s, o) => s + o.discount, 0));
  const totalTax = round2(shiftOrders.reduce((s, o) => s + o.tax, 0));
  const totalSales = round2(shiftOrders.reduce((s, o) => s + o.total, 0));
  return {
    orderCount: shiftOrders.length,
    grossSales,
    totalDiscount,
    totalTax,
    totalSales,
    cashSales,
    nonCashSales,
    cashIn,
    cashOut,
    expectedCash,
    paymentBreakdown,
  };
}

export function isValidMovement(v: unknown): v is CashDrawerMovement {
  if (!v || typeof v !== "object") return false;
  const m = v as Partial<CashDrawerMovement>;
  return (
    typeof m.id === "string" &&
    (m.type === "in" || m.type === "out") &&
    typeof m.amount === "number" &&
    Number.isFinite(m.amount) &&
    m.amount > 0 &&
    typeof m.reason === "string" &&
    typeof m.at === "number"
  );
}

export function isValidShift(v: unknown, validCurrency: (c: unknown) => c is Currency): v is Shift {
  if (!v || typeof v !== "object") return false;
  const s = v as Partial<Shift>;
  return (
    typeof s.id === "string" &&
    typeof s.cashierName === "string" &&
    validCurrency(s.currency) &&
    typeof s.openedAt === "number" &&
    typeof s.openingFloat === "number" &&
    Number.isFinite(s.openingFloat) &&
    s.openingFloat >= 0 &&
    Array.isArray(s.movements) &&
    s.movements.every(isValidMovement)
  );
}
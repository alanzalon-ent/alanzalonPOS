import { useState } from "react";
import { format as formatDate } from "date-fns";
import { ar } from "date-fns/locale";
import { useT, type TKey } from "@/lib/i18n";
import { usePos as usePosLang } from "@/lib/pos-store";
function useFormat() { const lang = usePosLang((s) => s.language); return (d: Date | number, f: string) => formatDate(d, f, lang === "ar" ? { locale: ar } : {}); }
import { CalendarIcon, Printer, ReceiptText, Settings2, Sun, CalendarDays, Wallet } from "lucide-react";
import { AdminPinForm, PosSettingsForm } from "./AdminPanel";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { computeShiftSummary, CURRENCIES, dayKey, isUnpaidOrder, orderNetSubtotal, paymentsByMethod, peso, pos, salesForDate, usePos, vatPercent, type Order, type Shift } from "@/lib/pos-store";
import { OrderMetadata } from "./OrderMetadata";
import { formatDiscrepancy, ShiftReportCard } from "./ShiftReportCard";

/**
 * The single merged settings surface outside Admin (⋯ menu →
 * "POS Settings / Reports"): the POS Settings form that used to live
 * inside Admin, together with the report tabs that were already here.
 * The Admin PIN is asked first, on every opening, before any of it is
 * shown — merging the surfaces did not remove the protection.
 */
export function SettingsReportsPanel({ onClose }: { onClose: () => void }) {
  const orders = usePos((s) => s.orders);
  const shifts = usePos((s) => s.shifts);
  const store = usePos((s) => s.store);
  const currency = usePos((s) => s.settings.currency);
  const closedDays = usePos((s) => s.closedDays);
  const { t, tv, lang, dir } = useT();
  const format = useFormat();
  const [unlocked, setUnlocked] = useState(false);
  const [tab, setTab] = useState("POS Settings");
  const [date, setDate] = useState<Date>(new Date());
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [expandedShiftId, setExpandedShiftId] = useState<string | null>(null);
  const [printingShiftId, setPrintingShiftId] = useState<string | null>(null);
  const reportDate = tab === "End of Day" ? new Date() : date;
  const daily = salesForDate(orders, reportDate);
  const paidOrders = orders.filter((o) => !isUnpaidOrder(o));
  const reportOrders = tab === "Latest Transactions" ? paidOrders : daily.transactions;
  const currencies = CURRENCIES;
  function printShiftZ(shift: Shift) {
    const originalTitle = document.title;
    document.title = `${store.name} — ${t("zReport")} · ${shift.cashierName}`;
    setPrintingShiftId(shift.id);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      window.print();
      document.title = originalTitle;
      setPrintingShiftId(null);
    }));
  }
  function printReport() {
    const originalTitle = document.title;
    document.title = `${store.name} — EOD ${dayKey(reportDate)}`;
    setPrinting(true);
    // Give React a frame to reveal the isolated printable report.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      window.print();
      document.title = originalTitle;
      setPrinting(false);
      if (tab === "End of Day") pos.closeDay(reportDate);
    }));
  }
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent dir={dir} className={unlocked ? "flex h-[min(780px,92dvh)] w-[calc(100%-1.5rem)] max-w-4xl flex-col gap-0 overflow-hidden rounded-lg p-0" : "w-[calc(100%-1.5rem)] max-w-sm rounded-lg"}>
      {!unlocked
        ? <AdminPinForm title={t("settingsReports")} description={store.name} pinId="settings-admin-pin" unlockLabel={t("unlockSettings")} onUnlock={() => setUnlocked(true)} onCancel={onClose} />
        : <>
      <header className="border-b px-5 py-4 pe-12"><DialogTitle className="font-display">{t("settingsReports")}</DialogTitle><DialogDescription className="mt-1 truncate">{store.name}</DialogDescription></header>
      <nav aria-label={t("settingsReports")} className="flex shrink-0 gap-1 overflow-x-auto border-b bg-secondary/50 p-2">{[["POS Settings", Settings2], ["Latest Transactions", ReceiptText], ["End of Day", Sun], ["Calendar History", CalendarDays], ["Shift History", Wallet]].map(([name, Icon]) => { const TabIcon = Icon as typeof ReceiptText; return <Button key={String(name)} variant={tab === name ? "default" : "ghost"} className="shrink-0" onClick={() => setTab(String(name))}><TabIcon />{t(({ "POS Settings": "POS Settings", "Latest Transactions": "latestTransactions", "End of Day": "endOfDay", "Calendar History": "calendarHistory", "Shift History": "shiftHistory" } as Record<string, TKey>)[String(name)] ?? "reports")}</Button>; })}</nav>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        {tab === "POS Settings" ? <PosSettingsForm /> : tab === "Shift History" ? (
          <div className="space-y-3">
            {shifts.map((shift) => {
              const summary = shift.summary ?? computeShiftSummary(shift, orders);
              const expanded = expandedShiftId === shift.id;
              const diff = typeof shift.discrepancy === "number" ? formatDiscrepancy(shift.discrepancy, shift.currency, t) : null;
              return (
                <div key={shift.id} className="rounded-lg border bg-card p-3">
                  <Button variant="ghost" className="h-auto w-full justify-between gap-3 whitespace-normal px-1 py-1 text-start" onClick={() => setExpandedShiftId(expanded ? null : shift.id)} aria-expanded={expanded}>
                    <span className="min-w-0">
                      <span className="block font-semibold">{shift.cashierName}</span>
                      <span className="block text-xs font-normal text-muted-foreground">
                        {format(shift.openedAt, "MMM d, h:mm a")} → {shift.closedAt ? format(shift.closedAt, "h:mm a") : ""} · {t("transactions", { n: summary.orderCount })}
                      </span>
                    </span>
                    <span className="shrink-0 text-end">
                      <span className="block font-display font-bold tabular">{peso(summary.totalSales, shift.currency)}</span>
                      {diff && <span className={`block text-xs font-medium tabular ${diff.tone}`}>{diff.label}</span>}
                    </span>
                  </Button>
                  {expanded && (
                    <div className="mt-3 space-y-2 border-t pt-3">
                      <ShiftReportCard shift={shift} summary={summary} printing={printingShiftId === shift.id} />
                      <div className="flex justify-end">
                        <Button size="sm" variant="outline" onClick={() => printShiftZ(shift)}><Printer />{t("printZReport")}</Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            {!shifts.length && <div className="py-16 text-center"><Wallet className="mx-auto mb-3 size-9 text-muted-foreground" /><p className="text-sm text-muted-foreground">{t("noShiftsYet")}</p></div>}
          </div>
        ) : <>
        {tab === "Calendar History" && <div className="mb-5"><Popover open={calendarOpen} onOpenChange={setCalendarOpen}><PopoverTrigger asChild><Button variant="outline" className="w-full justify-start sm:w-auto"><CalendarIcon />{format(date, "PPP")}</Button></PopoverTrigger><PopoverContent className="pointer-events-auto w-auto p-0" align="start"><Calendar locale={lang === "ar" ? ar : undefined} dir={dir} mode="single" selected={date} defaultMonth={date} onSelect={(value) => { if (value) { setDate(value); setCalendarOpen(false); } }} className="pointer-events-auto p-3" /></PopoverContent></Popover></div>}
        {tab !== "Latest Transactions" && <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-display text-lg font-semibold">{format(reportDate, "MMMM d, yyyy")}</h2>{closedDays.includes(dayKey(reportDate)) && <p className="mt-1 text-xs font-medium text-success">{t("eodIssued")}</p>}</div><Button onClick={printReport}><Printer />{tab === "End of Day" ? t("printEod") : t("printReport")}</Button></div>
          <div className="mb-6 rounded-lg border bg-card p-4"><p className="mb-4 text-sm text-muted-foreground">{t("totalTransactions")} <b className="float-end text-lg text-foreground tabular">{daily.count}</b></p><div className="space-y-4">{currencies.filter((c) => daily.transactions.some((o) => (o.currency ?? "PHP") === c) || c === currency).map((c) => { const group = daily.transactions.filter((o) => (o.currency ?? "PHP") === c); const breakdown = paymentsByMethod(group); return <div key={c} className="space-y-3 border-t pt-4"><div className="grid grid-cols-2 gap-4"><div><p className="text-xs text-muted-foreground">{t("grossSales")} · {c}</p><p className="mt-1 break-words font-display text-xl font-bold tabular">{peso(group.reduce((s, o) => s + orderNetSubtotal(o), 0), c)}</p></div><div><p className="text-xs text-muted-foreground">{t("collected")} · {c}</p><p className="mt-1 break-words font-display text-xl font-bold text-success tabular">{peso(group.reduce((s, o) => s + o.total, 0), c)}</p></div></div>{breakdown.length > 0 && <div className="rounded-md bg-secondary/50 p-3"><p className="mb-1.5 text-xs font-semibold text-muted-foreground">{t("paymentBreakdown")} · {c}</p><div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">{breakdown.map((b) => <div key={b.method} className="flex justify-between gap-2"><span>{tv(b.method)}</span><span className="font-semibold tabular">{peso(b.amount, c)}</span></div>)}</div></div>}</div>; })}</div></div>
        </>}
        <div className="mb-3 flex justify-between text-sm"><h2 className="font-semibold">{tab === "Latest Transactions" ? t("latestTransactions") : t("transactionLog")}</h2><span className="text-muted-foreground">{t("transactions", { n: reportOrders.length })}</span></div>
        <TransactionList orders={reportOrders} />
        </>}
      </div>
      {printing && <div className="pos-print-report"><h1>{store.name}</h1><p>{store.address}</p><h2>{t("endOfDay")} — {format(reportDate, "MMMM d, yyyy")}</h2><p>{t("totalTransactions")}: {daily.count}</p>{currencies.map((c) => { const group = daily.transactions.filter((o) => (o.currency ?? "PHP") === c); const breakdown = paymentsByMethod(group); return group.length > 0 && <div key={c}><p>{t("grossSales")} ({c}): {peso(group.reduce((s, o) => s + orderNetSubtotal(o), 0), c)}</p><p>{t("collected")} ({c}): {peso(group.reduce((s, o) => s + o.total, 0), c)}</p>{breakdown.map((b) => <p key={b.method}>{tv(b.method)} ({c}): {peso(b.amount, c)}</p>)}</div>; })}<TransactionList orders={daily.transactions} expandAll /><p>Alanzalon Enterprise</p></div>}
      </>}
    </DialogContent>
  </Dialog>;
}

function TransactionList({ orders, expandAll = false }: { orders: Order[]; expandAll?: boolean }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const { t, tv } = useT();
  const format = useFormat();
  return <div className="divide-y border-y">{orders.map((o) => <div key={o.id} className="py-3"><Button variant="ghost" className="h-auto w-full justify-between gap-3 whitespace-normal px-0 py-1 text-start" onClick={() => setExpanded(expanded === o.id ? null : o.id)} aria-expanded={expanded === o.id}><span className="min-w-0"><span className="block font-semibold">{t("order", { n: o.number })}</span><span className="block text-xs font-normal text-muted-foreground">{format(o.paidAt ?? o.createdAt, "MMM d, h:mm a")} · {t("items", { n: o.lines.reduce((s, l) => s + l.qty, 0) })} · {tv(o.method)}</span></span><span className="shrink-0 font-display font-bold tabular">{peso(o.total, o.currency ?? "PHP")}</span></Button>{(expandAll || expanded === o.id) && <div className="mt-2 space-y-1 border-s-2 border-primary ps-3 text-sm"><OrderMetadata order={o} />{o.lines.map((l, i) => <div key={i} className="flex justify-between gap-3"><div className="min-w-0"><span>{l.qty} × {l.name}</span>{l.addons && l.addons.length > 0 && <p dir="auto" className="text-start text-xs font-medium text-muted-foreground">{l.addons.map((a) => a.price > 0 ? `${a.label} (+${peso(a.price, o.currency ?? "PHP")})` : a.label).join(", ")}</p>}{l.note && <p dir="auto" className="whitespace-pre-wrap break-words text-start text-xs font-medium text-muted-foreground">{t("specialRequest")}: {l.note}</p>}</div><span className="shrink-0 tabular">{peso(l.qty * l.price, o.currency ?? "PHP")}</span></div>)}<p className="pt-2 text-xs text-muted-foreground">{t("discount")} {peso(o.discount, o.currency ?? "PHP")} · {o.taxIncluded ? t("includesVatLabel", { rate: vatPercent(o.taxRate ?? 0) }) : t("tax")} {peso(o.tax, o.currency ?? "PHP")}</p>{o.payments && o.payments.length > 1 && <div className="space-y-0.5 pt-1 text-xs text-muted-foreground">{o.payments.map((p, i) => <div key={i} className="flex justify-between gap-2"><span>{tv(p.method)}{p.method.toLowerCase() === "cash" && p.tendered !== undefined && p.tendered > p.amount ? ` (${t("tendered")}: ${peso(p.tendered, o.currency ?? "PHP")}, ${t("change")}: ${peso(p.change ?? 0, o.currency ?? "PHP")})` : ""}</span><span className="font-medium tabular">{peso(p.amount, o.currency ?? "PHP")}</span></div>)}</div>}</div>}</div>)}{!orders.length && <div className="py-16 text-center"><ReceiptText className="mx-auto mb-3 size-9 text-muted-foreground" /><p className="text-sm text-muted-foreground">{t("noTransactions")}</p></div>}</div>;
}

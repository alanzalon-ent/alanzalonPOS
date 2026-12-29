import { useState } from "react";
import { format as formatDate } from "date-fns";
import { ar } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/i18n";
import {
  dayKey, isUnpaidOrder, orderPaymentBreakdown, peso, roundMoney, usePos, vatPercent,
  type Currency, type Order,
} from "@/lib/pos-store";

type Range = "today" | "yesterday" | "all";

/**
 * Hidden order history: past orders (Done and/or paid), newest first.
 * Opened only from the discreet History button in the cashier top nav —
 * it is not a main tab, so the cashier screen stays clean.
 */
export function HistoryPanel({ onClose }: { onClose: () => void }) {
  const orders = usePos((s) => s.orders);
  const store = usePos((s) => s.store);
  const currency = usePos((s) => s.settings.currency);
  const { t, tv, lang, dir } = useT();
  const [range, setRange] = useState<Range>("today");
  const format = (d: number, f: string) => formatDate(d, f, lang === "ar" ? { locale: ar } : {});

  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const inRange = (order: Order) => {
    if (range === "all") return true;
    const key = dayKey(new Date(order.paidAt ?? order.createdAt));
    return key === dayKey(range === "today" ? today : yesterday);
  };
  const past = orders
    .filter((o) => (o.status === "Done" || !isUnpaidOrder(o)) && inRange(o))
    .sort((a, b) => (b.paidAt ?? b.createdAt) - (a.paidAt ?? a.createdAt));

  // Sales totals stay separated by currency so historical orders keep
  // the currency they were paid in.
  const totals = new Map<Currency, number>();
  for (const order of past) {
    if (isUnpaidOrder(order)) continue;
    const c = order.currency ?? currency;
    totals.set(c, roundMoney((totals.get(c) ?? 0) + order.total));
  }

  const ranges: { value: Range; label: "today" | "yesterday" | "All" }[] = [
    { value: "today", label: "today" },
    { value: "yesterday", label: "yesterday" },
    { value: "all", label: "All" },
  ];

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent dir={dir} className="flex h-[min(780px,92dvh)] w-[calc(100%-1.5rem)] max-w-2xl flex-col gap-0 overflow-hidden rounded-lg p-0">
        <header className="border-b px-5 py-4 pe-12">
          <DialogTitle className="font-display">{t("history")} · {t("pastOrders")}</DialogTitle>
          <DialogDescription className="mt-1 truncate">{store.name}</DialogDescription>
        </header>
        <div className="flex shrink-0 flex-wrap items-center gap-1 border-b bg-secondary/50 p-2">
          {ranges.map((r) => (
            <Button key={r.value} variant={range === r.value ? "default" : "ghost"} className="shrink-0" onClick={() => setRange(r.value)}>
              {t(r.label)}
            </Button>
          ))}
          <span className="ms-auto px-2 text-sm text-muted-foreground">
            {t("transactions", { n: past.length })}
            {totals.size > 0 && (
              <> · {t("totalSales")}: <b className="text-foreground tabular">{[...totals].map(([c, sum]) => peso(sum, c)).join(" · ")}</b></>
            )}
          </span>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 sm:p-6">
          {past.map((order) => {
            const orderCurrency = order.currency ?? currency;
            return (
              <article key={order.id} className="rounded-lg border bg-card p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-lg font-bold">#{order.number}</span>
                  <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-bold uppercase">{tv(order.status)}</span>
                  {isUnpaidOrder(order)
                    ? <span className="rounded-full bg-destructive px-2 py-0.5 text-[11px] font-bold uppercase text-destructive-foreground">{t("unpaid")}</span>
                    : <span className="rounded-full bg-success px-2 py-0.5 text-[11px] font-bold uppercase text-foreground">{t("paid")}</span>}
                  <span className="ms-auto text-xs text-muted-foreground">{format(order.paidAt ?? order.createdAt, "MMM d, yyyy · h:mm a")}</span>
                </div>
                <ul className="mt-2 space-y-1 border-t pt-2 text-sm">
                  {order.lines.map((line, i) => (
                    <li key={i} className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1"><b>{line.qty}×</b> {line.name}
                        {line.addons && line.addons.length > 0 && <span className="text-muted-foreground"> ({line.addons.map((a) => a.label).join(", ")})</span>}
                        {line.note && <span className="block text-xs font-semibold text-accent-foreground">{t("specialRequest")}: {line.note}</span>}
                      </span>
                      <span className="tabular text-muted-foreground">{peso(line.price * line.qty, orderCurrency)}</span>
                    </li>
                  ))}
                </ul>
                {(order.discount > 0 || order.tax > 0) && (
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground tabular">
                    {order.discount > 0 && <span>{t("discount")}: −{peso(order.discount, orderCurrency)}</span>}
                    {order.tax > 0 && <span>{t(order.taxIncluded ? "includesVatLabel" : "vatRateLabel", { rate: vatPercent(order.taxRate ?? 0) })}: {peso(order.tax, orderCurrency)}</span>}
                  </div>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-2 text-sm">
                  <span className="text-muted-foreground">
                    {orderPaymentBreakdown(order).map((part) => `${tv(part.method)} ${peso(part.amount, orderCurrency)}`).join(" + ")}
                  </span>
                  <span className="ms-auto font-display font-bold tabular">{t("total")}: {peso(order.total, orderCurrency)}</span>
                </div>
              </article>
            );
          })}
          {!past.length && <p className="py-10 text-center text-sm text-muted-foreground">{t("noPastOrders")}</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

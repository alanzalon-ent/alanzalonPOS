import { format as formatDate } from "date-fns";
import { ar } from "date-fns/locale";
import { useT } from "@/lib/i18n";
import { peso, usePos, type Shift, type ShiftSummary } from "@/lib/pos-store";

export function formatDiscrepancy(discrepancy: number, currency: Shift["currency"], t: ReturnType<typeof useT>["t"]) {
  if (Math.abs(discrepancy) < 0.005) return { label: `${t("exact")} (${peso(0, currency)})`, tone: "text-success" };
  if (discrepancy > 0) return { label: `${t("over")} (+${peso(discrepancy, currency)})`, tone: "text-success" };
  return { label: `${t("short")} (-${peso(Math.abs(discrepancy), currency)})`, tone: "text-destructive" };
}

export function ShiftReportCard({ shift, summary, printing = false }: { shift: Shift; summary: ShiftSummary; printing?: boolean }) {
  const { t, tv, lang } = useT();
  const store = usePos((s) => s.store);
  const fmt = (ts: number) => formatDate(ts, "MMM d, h:mm a", lang === "ar" ? { locale: ar } : {});
  const cur = shift.currency;
  const isClosed = typeof shift.closedAt === "number";
  const diff = typeof shift.discrepancy === "number" ? formatDiscrepancy(shift.discrepancy, cur, t) : null;

  return <>
    <div className="space-y-4 rounded-lg border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b pb-3">
        <div>
          <p className="font-display text-base font-semibold">{shift.cashierName}</p>
          <p className="text-xs text-muted-foreground">
            {t("openedAt")}: {fmt(shift.openedAt)}
            {isClosed && shift.closedAt ? ` · ${t("closedAt")}: ${fmt(shift.closedAt)}` : ""}
          </p>
        </div>
        <span className="rounded-md bg-secondary px-2 py-0.5 text-xs font-semibold">
          {isClosed ? t("zReport") : t("xReport")} · {cur}
        </span>
      </div>

      <div className="space-y-1.5">
        <div className="flex justify-between"><span className="text-muted-foreground">{t("openingFloat")}</span><span className="font-medium tabular">{peso(shift.openingFloat, cur)}</span></div>
        <div className="flex justify-between"><span className="text-muted-foreground">{t("cashSales")}</span><span className="font-medium tabular">+{peso(summary.cashSales, cur)}</span></div>
        <div className="flex justify-between"><span className="text-muted-foreground">{t("cashIn")}</span><span className="font-medium text-success tabular">+{peso(summary.cashIn, cur)}</span></div>
        <div className="flex justify-between"><span className="text-muted-foreground">{t("cashOut")}</span><span className="font-medium text-destructive tabular">-{peso(summary.cashOut, cur)}</span></div>
        <div className="flex justify-between border-t pt-2 font-display text-base font-bold">
          <span>{t("expectedCash")}</span>
          <span className="tabular">{peso(summary.expectedCash, cur)}</span>
        </div>
        {isClosed && typeof shift.countedCash === "number" && diff && <>
          <div className="flex justify-between font-medium">
            <span className="text-muted-foreground">{t("countedCash")}</span>
            <span className="tabular">{peso(shift.countedCash, cur)}</span>
          </div>
          <div className="flex justify-between font-semibold">
            <span>{t("discrepancy")}</span>
            <span className={`tabular ${diff.tone}`}>{diff.label}</span>
          </div>
        </>}
      </div>

      <div className="grid grid-cols-2 gap-3 border-t pt-3 sm:grid-cols-4">
        <div><p className="text-xs text-muted-foreground">{t("totalTransactions")}</p><p className="font-display font-bold tabular">{summary.orderCount}</p></div>
        <div><p className="text-xs text-muted-foreground">{t("nonCashSales")}</p><p className="font-display font-bold tabular">{peso(summary.nonCashSales, cur)}</p></div>
        <div><p className="text-xs text-muted-foreground">{t("vat")}</p><p className="font-display font-bold tabular">{peso(summary.totalTax, cur)}</p></div>
        <div><p className="text-xs text-muted-foreground">{t("collected")}</p><p className="font-display font-bold text-success tabular">{peso(summary.totalSales, cur)}</p></div>
      </div>

      {summary.paymentBreakdown.length > 0 && (
        <div className="rounded-md bg-secondary/50 p-3">
          <p className="mb-1.5 text-xs font-semibold text-muted-foreground">{t("paymentBreakdown")}</p>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
            {summary.paymentBreakdown.map((b) => (
              <div key={b.method} className="flex justify-between gap-2">
                <span>{tv(b.method)}</span>
                <span className="font-semibold tabular">{peso(b.amount, cur)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {shift.movements.length > 0 && (
        <div className="border-t pt-3">
          <p className="mb-2 text-xs font-semibold text-muted-foreground">{t("cashMovements")}</p>
          <div className="space-y-1.5">
            {shift.movements.map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <span className={`me-1.5 rounded px-1.5 py-0.5 font-semibold ${m.type === "in" ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive"}`}>
                    {m.type === "in" ? t("cashIn") : t("cashOut")}
                  </span>
                  <span dir="auto" className="break-words">{m.reason}</span>
                  <span className="ms-1.5 text-muted-foreground">· {fmt(m.at)}</span>
                </div>
                <span className={`shrink-0 font-semibold tabular ${m.type === "in" ? "text-success" : "text-destructive"}`}>
                  {m.type === "in" ? "+" : "-"}{peso(m.amount, cur)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>

    {printing && (
      <div className="pos-print-report">
        <h1>{store.name}</h1>
        {store.address && <p>{store.address}</p>}
        <h2>{isClosed ? t("zReport") : t("xReport")} — {cur}</h2>
        <p>{t("cashierOnDuty")}: {shift.cashierName}</p>
        <p>{t("openedAt")}: {fmt(shift.openedAt)}{isClosed && shift.closedAt ? ` | ${t("closedAt")}: ${fmt(shift.closedAt)}` : ""}</p>
        <p>{t("openingFloat")}: {peso(shift.openingFloat, cur)}</p>
        <p>{t("cashSales")}: {peso(summary.cashSales, cur)}</p>
        <p>{t("cashIn")}: {peso(summary.cashIn, cur)} | {t("cashOut")}: {peso(summary.cashOut, cur)}</p>
        <p><strong>{t("expectedCash")}: {peso(summary.expectedCash, cur)}</strong></p>
        {isClosed && typeof shift.countedCash === "number" && diff && <>
          <p>{t("countedCash")}: {peso(shift.countedCash, cur)}</p>
          <p><strong>{t("discrepancy")}: {diff.label}</strong></p>
        </>}
        <p>{t("totalTransactions")}: {summary.orderCount} | {t("vat")}: {peso(summary.totalTax, cur)} | {t("collected")}: {peso(summary.totalSales, cur)}</p>
        {summary.paymentBreakdown.map((b) => <p key={b.method}>{tv(b.method)}: {peso(b.amount, cur)}</p>)}
        {shift.movements.map((m) => <p key={m.id}>{m.type === "in" ? t("cashIn") : t("cashOut")}: {m.reason} ({m.type === "in" ? "+" : "-"}{peso(m.amount, cur)})</p>)}
        <p>Alanzalon Enterprise</p>
      </div>
    )}
  </>;
}
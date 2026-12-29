import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, Lock, Printer, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/i18n";
import { computeShiftSummary, peso, pos, roundMoney, usePos, type CashMovementType, type Shift } from "@/lib/pos-store";
import { formatDiscrepancy, ShiftReportCard } from "./ShiftReportCard";

export function ShiftModal({ onClose }: { onClose: () => void }) {
  const activeShift = usePos((s) => s.activeShift);
  const orders = usePos((s) => s.orders);
  const store = usePos((s) => s.store);
  const { t, dir } = useT();

  const [moveType, setMoveType] = useState<CashMovementType>("out");
  const [moveAmount, setMoveAmount] = useState("");
  const [moveReason, setMoveReason] = useState("");
  const [moveErr, setMoveErr] = useState("");

  const [closingMode, setClosingMode] = useState(false);
  const [countedCash, setCountedCash] = useState("");
  const [closeErr, setCloseErr] = useState("");
  const [closedShift, setClosedShift] = useState<Shift | null>(null);
  const [printing, setPrinting] = useState(false);

  const liveSummary = activeShift ? computeShiftSummary(activeShift, orders) : null;
  const parsedCounted = countedCash.trim() === "" ? NaN : Number(countedCash);
  const previewDiff = activeShift && liveSummary && Number.isFinite(parsedCounted) && parsedCounted >= 0
    ? formatDiscrepancy(roundMoney(parsedCounted - liveSummary.expectedCash), activeShift.currency, t)
    : null;

  function triggerPrint(title: string) {
    const prev = document.title;
    document.title = `${store.name} — ${title}`;
    setPrinting(true);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      window.print();
      document.title = prev;
      setPrinting(false);
    }));
  }

  function handleRecordMovement(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(moveAmount);
    if (!Number.isFinite(amt) || amt <= 0 || !moveReason.trim()) { setMoveErr(t("movementInvalid")); return; }
    setMoveErr("");
    pos.recordCashMovement(moveType, amt, moveReason);
    setMoveAmount("");
    setMoveReason("");
  }

  function handleCloseShift(e: React.FormEvent) {
    e.preventDefault();
    if (!Number.isFinite(parsedCounted) || parsedCounted < 0) { setCloseErr(t("countedInvalid")); return; }
    setCloseErr("");
    const result = pos.closeShift(parsedCounted);
    setClosedShift(result);
    setClosingMode(false);
    setCountedCash("");
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent dir={dir} className="flex max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-2xl flex-col gap-0 overflow-hidden rounded-lg p-0">
        <header className="border-b px-5 py-4 pe-12">
          <DialogTitle className="flex items-center gap-2 font-display"><Wallet className="size-5 text-primary" />{t("shiftManagement")}</DialogTitle>
          <DialogDescription className="mt-1 truncate">{store.name}</DialogDescription>
        </header>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
          {closedShift && closedShift.summary ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 rounded-lg bg-success/10 px-4 py-3 text-sm font-semibold text-success">
                <CheckCircle2 className="size-5 shrink-0" />
                <span>{t("shiftClosedSuccess")}</span>
              </div>
              <ShiftReportCard shift={closedShift} summary={closedShift.summary} printing={printing} />
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" onClick={() => triggerPrint(t("zReport"))}><Printer />{t("printZReport")}</Button>
                <Button onClick={onClose}>{t("done")}</Button>
              </div>
            </div>
          ) : !activeShift ? (
            <OpenShiftForm onCancel={onClose} />
          ) : liveSummary && (
            <>
              <ShiftReportCard shift={activeShift} summary={liveSummary} printing={printing} />

              <form onSubmit={handleRecordMovement} className="space-y-3 rounded-lg border bg-secondary/30 p-4">
                <h3 className="text-sm font-semibold">{t("cashDrawerOps")}</h3>
                <div className="grid grid-cols-2 gap-2">
                  <Button type="button" variant={moveType === "in" ? "default" : "outline"} onClick={() => setMoveType("in")}>
                    <ArrowDownLeft className="size-4" />{t("cashIn")}
                  </Button>
                  <Button type="button" variant={moveType === "out" ? "destructive" : "outline"} onClick={() => setMoveType("out")}>
                    <ArrowUpRight className="size-4" />{t("cashOut")}
                  </Button>
                </div>
                <div className="grid gap-2 sm:grid-cols-[140px_1fr_auto]">
                  <Input type="number" min="0.01" step="0.01" value={moveAmount} onChange={(e) => setMoveAmount(e.target.value)} placeholder={`${t("amount")} (${activeShift.currency})`} aria-label={t("amount")} className="tabular" />
                  <Input value={moveReason} onChange={(e) => setMoveReason(e.target.value)} placeholder={t("reasonPlaceholder")} aria-label={t("reason")} />
                  <Button type="submit">{t("recordMovement")}</Button>
                </div>
                {moveErr && <p role="alert" className="text-xs text-destructive">{moveErr}</p>}
              </form>

              {closingMode ? (
                <form onSubmit={handleCloseShift} className="space-y-3 rounded-lg border border-primary/40 bg-primary/5 p-4">
                  <h3 className="font-display text-sm font-semibold">{t("zReport")}</h3>
                  <p className="text-xs text-muted-foreground">{t("expectedCash")}: <strong className="text-foreground tabular">{peso(liveSummary.expectedCash, activeShift.currency)}</strong></p>
                  <div>
                    <label htmlFor="counted-cash" className="mb-1.5 block text-sm font-medium">{t("countedCash")} ({activeShift.currency})</label>
                    <Input id="counted-cash" type="number" min="0" step="0.01" value={countedCash} onChange={(e) => setCountedCash(e.target.value)} placeholder="0.00" className="tabular" />
                  </div>
                  {previewDiff && (
                    <p className="text-sm font-semibold">
                      {t("discrepancy")}: <span className={`tabular ${previewDiff.tone}`}>{previewDiff.label}</span>
                    </p>
                  )}
                  {closeErr && <p role="alert" className="text-xs text-destructive">{closeErr}</p>}
                  <div className="flex flex-wrap justify-end gap-2 pt-1">
                    <Button type="button" variant="outline" onClick={() => { setClosingMode(false); setCloseErr(""); }}>{t("cancel")}</Button>
                    <Button type="submit" variant="destructive"><Lock className="size-4" />{t("confirmCloseShift")}</Button>
                  </div>
                </form>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <Button type="button" variant="outline" onClick={() => triggerPrint(t("xReport"))}><Printer />{t("printXReport")}</Button>
                  <Button type="button" variant="destructive" onClick={() => setClosingMode(true)}><Lock className="size-4" />{t("closeShift")}</Button>
                </div>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
/**
 * Open-shift form: cashier name + opening cash in the drawer. The amount
 * must be typed explicitly (enter 0 for an empty drawer) — there is no
 * pre-filled default, so opening a shift always records a counted amount.
 * Used by the Shift dialog and by the Cashier shift gate screen.
 */
export function OpenShiftForm({ onCancel }: { onCancel?: () => void }) {
  const staff = usePos((s) => s.staff);
  const currency = usePos((s) => s.settings.currency);
  const { t } = useT();
  const [cashierName, setCashierName] = useState(staff[0]?.name ?? "");
  const [openingFloat, setOpeningFloat] = useState("");
  const [openErr, setOpenErr] = useState("");

  function handleOpenShift(e: React.FormEvent) {
    e.preventDefault();
    const name = cashierName.trim();
    const floatVal = Number(openingFloat);
    if (!name) { setOpenErr(t("shiftNameRequired")); return; }
    if (openingFloat.trim() === "" || !Number.isFinite(floatVal) || floatVal < 0) { setOpenErr(t("shiftFloatInvalid")); return; }
    setOpenErr("");
    pos.openShift(name, floatVal);
  }

  return (
    <form onSubmit={handleOpenShift} className="space-y-4">
      <div>
        <label htmlFor="shift-cashier" className="mb-1.5 block text-sm font-medium">{t("cashierOnDuty")}</label>
        <Input id="shift-cashier" value={cashierName} onChange={(e) => setCashierName(e.target.value)} placeholder={t("cashierName")} />
        {staff.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {staff.map((person) => (
              <Button key={person.id} type="button" size="sm" variant={cashierName === person.name ? "default" : "secondary"} onClick={() => setCashierName(person.name)}>
                {person.name}
              </Button>
            ))}
          </div>
        )}
      </div>
      <div>
        <label htmlFor="shift-float" className="mb-1.5 block text-sm font-medium">{t("openingFloat")} ({currency})</label>
        <Input id="shift-float" type="number" min="0" step="0.01" inputMode="decimal" placeholder="0.00" value={openingFloat} onChange={(e) => setOpeningFloat(e.target.value)} className="tabular" />
        <p className="mt-1.5 text-xs text-muted-foreground">{t("openingCashHint")}</p>
      </div>
      {openErr && <p role="alert" className="text-sm text-destructive">{openErr}</p>}
      <div className="flex justify-end gap-2 pt-2">
        {onCancel && <Button type="button" variant="outline" onClick={onCancel}>{t("close")}</Button>}
        <Button type="submit" className="min-h-12 px-6 text-base font-bold">{t("startShift")}</Button>
      </div>
    </form>
  );
}

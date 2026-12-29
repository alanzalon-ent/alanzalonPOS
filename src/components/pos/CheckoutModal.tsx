import { useState } from "react";
import { ArrowLeftRight, Banknote, CreditCard, Smartphone, X, CheckCircle2 } from "lucide-react";
import { peso, pos, roundMoney, SPLIT_CASH_CARD, TAX_RATE, usePos, vatPercent, type Order, type PaymentMethod, type PaymentSplit } from "@/lib/pos-store";
import { Button } from "@/components/ui/button";
import { OrderMetadata } from "./OrderMetadata";
import { useT } from "@/lib/i18n";

const cleanDecimal = (v: string) => {
  const cleaned = v.replace(/[^\d.]/g, "");
  const [head, ...rest] = cleaned.split(".");
  return rest.length ? `${head}.${rest.join("")}` : cleaned;
};

export function CheckoutModal({ total, orderToSettle, onClose }: { total?: number; orderToSettle?: Order; onClose: () => void }) {
  const settings = usePos((s) => s.settings);
  const { t, tv } = useT();
  const store = usePos((s) => s.store);
  const orderType = usePos((s) => s.orderType);
  const pagerNumber = usePos((s) => s.pagerNumber);
  const amount = roundMoney(orderToSettle ? orderToSettle.total : (total ?? 0));
  const displayCurrency = orderToSettle?.currency ?? settings.currency;
  const cashOption = settings.paymentOptions.find((id) => id.toLowerCase() === "cash");
  const cardOption = settings.paymentOptions.find((id) => id.toLowerCase() === "card");
  const canSplit = Boolean(cashOption && cardOption);
  const methods = [
    ...settings.paymentOptions.map((id) => ({ id, icon: id.toLowerCase() === "cash" ? Banknote : id.toLowerCase() === "card" ? CreditCard : Smartphone })),
    ...(canSplit ? [{ id: SPLIT_CASH_CARD, icon: ArrowLeftRight }] : []),
  ];
  const [method, setMethod] = useState<PaymentMethod>(settings.paymentOptions[0] ?? "Cash");
  const [tendered, setTendered] = useState("");
  const [cashShare, setCashShare] = useState("");
  const [cardShare, setCardShare] = useState("");
  const [splitCashTendered, setSplitCashTendered] = useState("");
  const [receipt, setReceipt] = useState<Order | null>(null);
  const [payError, setPayError] = useState("");
  const cash = parseFloat(tendered) || 0;
  const change = cash - amount;
  const isSplit = method === SPLIT_CASH_CARD;
  const cashPayment = !isSplit && method.toLowerCase() === "cash";
  const cashPart = roundMoney(parseFloat(cashShare) || 0);
  const cardPart = roundMoney(parseFloat(cardShare) || 0);
  const splitTenderedValue = splitCashTendered.trim() === "" ? cashPart : roundMoney(parseFloat(splitCashTendered) || 0);
  const splitChange = roundMoney(splitTenderedValue - cashPart);
  const splitPartsValid = cashPart > 0 && cardPart > 0 && Math.abs(roundMoney(cashPart + cardPart) - amount) <= 0.005;
  const splitCashValid = splitTenderedValue >= cashPart;
  const canPay = Boolean(orderToSettle || orderType) && (isSplit
    ? (canSplit && splitPartsValid && splitCashValid)
    : (settings.paymentOptions.includes(method) && (!cashPayment || cash >= amount)));
  const quick = [Math.ceil(amount), Math.ceil(amount / 100) * 100, Math.ceil(amount / 500) * 500, 1000].filter((v, i, a) => a.indexOf(v) === i && v >= amount);
  const splitQuick = cashPart > 0
    ? [Math.ceil(cashPart), Math.ceil(cashPart / 50) * 50, Math.ceil(cashPart / 100) * 100, Math.ceil(cashPart / 500) * 500].filter((v, i, a) => a.indexOf(v) === i && v >= cashPart).slice(0, 4)
    : [];
  const receiptCurrency = receipt?.currency ?? displayCurrency;

  const onCashShareChange = (raw: string) => {
    const next = cleanDecimal(raw);
    setCashShare(next);
    const parsed = parseFloat(next);
    if (Number.isFinite(parsed) && parsed > 0 && parsed < amount) {
      setCardShare(roundMoney(amount - parsed).toFixed(2));
    } else if (!next) {
      setCardShare("");
    } else {
      setCardShare("0.00");
    }
  };
  const onCardShareChange = (raw: string) => {
    const next = cleanDecimal(raw);
    setCardShare(next);
    const parsed = parseFloat(next);
    if (Number.isFinite(parsed) && parsed > 0 && parsed < amount) {
      setCashShare(roundMoney(amount - parsed).toFixed(2));
    } else if (!next) {
      setCashShare("");
    } else {
      setCashShare("0.00");
    }
  };
  const confirm = () => {
    try { confirmPayment(); } catch (e) { setPayError(e instanceof Error ? e.message : t("shiftClosedHint")); }
  };
  const confirmPayment = () => {
    if (isSplit && cashOption && cardOption) {
      const payments: PaymentSplit[] = [
        { method: cashOption, amount: cashPart, tendered: splitTenderedValue, change: Math.max(0, splitChange) },
        { method: cardOption, amount: cardPart },
      ];
      setReceipt(orderToSettle ? pos.settleOrder(orderToSettle.id, SPLIT_CASH_CARD, 0, payments) : pos.checkout(SPLIT_CASH_CARD, 0, payments));
      return;
    }
    setReceipt(orderToSettle ? pos.settleOrder(orderToSettle.id, method, cash) : pos.checkout(method, cash));
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-shell/70 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="max-h-[92dvh] w-full max-w-md animate-pop overflow-y-auto rounded-2xl bg-card p-6 shadow-card" onClick={(e) => e.stopPropagation()}>
        {receipt ? (
          <div className="text-center">
            <CheckCircle2 className="mx-auto size-14 text-success" />
            <h2 className="mt-3 font-display text-xl font-semibold">{t("paymentSuccessful")}</h2>
            <p className="mt-1 font-semibold">{store.name}</p>
            <p className="text-sm text-muted-foreground">{orderToSettle ? t("orderSettled", { n: receipt.number }) : t("sentToKitchen", { n: receipt.number })}</p>
            <div className="mt-5 space-y-1 rounded-xl border border-dashed p-4 text-start text-sm tabular">
              <OrderMetadata order={receipt} />
              {receipt.lines.map((l, i) => (
                <div key={i}>
                  <div className="flex justify-between gap-3"><span>{l.qty}× {l.name}</span><span>{peso(l.qty * l.price, receiptCurrency)}</span></div>
                  {l.addons && l.addons.length > 0 && <p dir="auto" className="text-start text-xs font-medium text-muted-foreground">{l.addons.map((a) => a.price > 0 ? `${a.label} (+${peso(a.price, receiptCurrency)})` : a.label).join(", ")}</p>}
                  {l.note && <p dir="auto" className="whitespace-pre-wrap break-words text-start text-xs font-medium text-muted-foreground">{t("specialRequest")}: {l.note}</p>}
                </div>
              ))}
              <div className="my-2 border-t border-dashed" />
              <div className="flex justify-between text-muted-foreground"><span>{t("subtotal")}</span><span>{peso(receipt.subtotal, receiptCurrency)}</span></div>
              {receipt.discount > 0 && <div className="flex justify-between text-muted-foreground"><span>{t("discount")}</span><span>−{peso(receipt.discount, receiptCurrency)}</span></div>}
              {receipt.tax > 0 && <div className="flex justify-between text-muted-foreground"><span>{t(receipt.taxIncluded ? "includesVatLabel" : "vatRateLabel", { rate: vatPercent(receipt.taxRate ?? TAX_RATE) })}</span><span>{peso(receipt.tax, receiptCurrency)}</span></div>}
              <div className="flex justify-between font-bold"><span>{t("total")}</span><span>{peso(receipt.total, receiptCurrency)}</span></div>
              {receipt.payments && receipt.payments.length > 1 ? (
                <div className="space-y-1 pt-1">
                  {receipt.payments.map((p, i) => (
                    <div key={i}>
                      <div className="flex justify-between text-muted-foreground"><span>{tv(p.method)}</span><span>{peso(p.amount, receiptCurrency)}</span></div>
                      {p.method.toLowerCase() === "cash" && p.tendered !== undefined && p.tendered > p.amount && (
                        <p className="text-end text-xs text-muted-foreground">{t("tendered")}: {peso(p.tendered, receiptCurrency)} · {t("change")}: {peso(p.change ?? 0, receiptCurrency)}</p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex justify-between text-muted-foreground"><span>{tv(receipt.method)}</span><span>{peso(receipt.tendered, receiptCurrency)}</span></div>
              )}
              {receipt.change > 0 && <div className="flex justify-between font-semibold text-success"><span>{t("change")}</span><span>{peso(receipt.change, receiptCurrency)}</span></div>}
            </div>
            <Button onClick={onClose} className="mt-5 h-auto w-full py-3 font-semibold">{t("newSale")}</Button>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold">{orderToSettle ? t("settleOrder", { n: orderToSettle.number }) : t("charge")}</h2>
              <Button variant="ghost" size="icon" onClick={onClose} aria-label={t("close")}><X /></Button>
            </div>
            <div className="mt-2 font-display text-4xl font-bold tabular">{peso(amount, displayCurrency)}</div>
            <div className="mt-3"><OrderMetadata order={orderToSettle ?? { orderType, pagerNumber }} /></div>
            <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {methods.map(({ id, icon: Icon }) => (
                <Button variant="outline" key={id} onClick={() => setMethod(id)}
                  className={`h-auto flex-col gap-1.5 whitespace-normal break-words border-2 py-3 text-sm font-semibold ${method === id ? "border-primary bg-accent" : "border-border hover:bg-muted"}`}>
                  <Icon className="size-5" />{tv(id)}
                </Button>
              ))}
            </div>
            {cashPayment ? (
              <div className="mt-5">
                <label className="text-sm font-medium text-muted-foreground" htmlFor="tendered">{t("cashTendered")}</label>
                <input id="tendered" inputMode="decimal" autoFocus value={tendered} onChange={(e) => setTendered(cleanDecimal(e.target.value))}
                  placeholder="0.00" className="mt-1 w-full rounded-xl border bg-background px-4 py-3 font-display text-2xl tabular outline-none focus:ring-2 focus:ring-ring" />
                <div className="mt-2 flex flex-wrap gap-2">
                  {quick.map((v) => <Button variant="secondary" key={v} onClick={() => setTendered(String(v))} className="tabular">{peso(v, displayCurrency)}</Button>)}
                </div>
                <div className={`mt-4 flex justify-between rounded-xl px-4 py-3 font-semibold tabular ${change >= 0 && cash > 0 ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"}`}>
                  <span>{t("change")}</span><span>{cash > 0 ? peso(Math.max(0, change), displayCurrency) : "—"}</span>
                </div>
              </div>
            ) : isSplit ? (
              <div className="mt-5 space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-sm font-medium text-muted-foreground" htmlFor="split-cash">{t("cashAmount")}</label>
                    <input id="split-cash" inputMode="decimal" autoFocus value={cashShare} onChange={(e) => onCashShareChange(e.target.value)}
                      placeholder="0.00" className="mt-1 w-full rounded-xl border bg-background px-3 py-2.5 font-display text-xl tabular outline-none focus:ring-2 focus:ring-ring" />
                  </div>
                  <div>
                    <label className="text-sm font-medium text-muted-foreground" htmlFor="split-card">{t("cardAmount")}</label>
                    <input id="split-card" inputMode="decimal" value={cardShare} onChange={(e) => onCardShareChange(e.target.value)}
                      placeholder="0.00" className="mt-1 w-full rounded-xl border bg-background px-3 py-2.5 font-display text-xl tabular outline-none focus:ring-2 focus:ring-ring" />
                  </div>
                </div>
                {(cashShare || cardShare) && !splitPartsValid && (
                  <p className="text-xs font-medium text-destructive">{t("splitInvalidAmounts", { total: peso(amount, displayCurrency) })}</p>
                )}
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <label className="text-sm font-medium text-muted-foreground" htmlFor="split-tendered">{t("cashTendered")}</label>
                    <span className="text-xs text-muted-foreground">{t("splitExactCashHint")}</span>
                  </div>
                  <input id="split-tendered" inputMode="decimal" value={splitCashTendered} onChange={(e) => setSplitCashTendered(cleanDecimal(e.target.value))}
                    placeholder={cashPart > 0 ? cashPart.toFixed(2) : "0.00"} className="mt-1 w-full rounded-xl border bg-background px-3 py-2.5 font-display text-xl tabular outline-none focus:ring-2 focus:ring-ring" />
                  {splitQuick.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {splitQuick.map((v) => <Button variant="secondary" size="sm" key={v} onClick={() => setSplitCashTendered(String(v))} className="tabular">{peso(v, displayCurrency)}</Button>)}
                    </div>
                  )}
                </div>
                {splitPartsValid && !splitCashValid && (
                  <p className="text-xs font-medium text-destructive">{t("splitInsufficientCash", { amount: peso(cashPart, displayCurrency) })}</p>
                )}
                <div className={`flex justify-between rounded-xl px-4 py-3 font-semibold tabular ${splitPartsValid && splitCashValid && splitChange > 0 ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"}`}>
                  <span>{t("change")}</span><span>{splitPartsValid && splitCashValid ? peso(Math.max(0, splitChange), displayCurrency) : "—"}</span>
                </div>
              </div>
            ) : (
              <p className="mt-5 rounded-xl bg-muted p-4 text-sm text-muted-foreground">
                {t("payment", { m: tv(method) })}
              </p>
            )}
            {payError && <p role="alert" className="mt-4 rounded-xl bg-destructive/10 px-4 py-3 text-sm font-semibold text-destructive">{payError}</p>}
            <Button disabled={!canPay} onClick={confirm}
              className="mt-5 h-auto w-full bg-success py-4 text-lg font-bold text-success-foreground shadow-charge hover:bg-success/90">
              {t("confirmPayment")}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { ArrowLeft, History as HistoryIcon, Undo2 } from "lucide-react";
import { TopNav } from "./TopNav";
import { DeviceHeader } from "./DeviceHeader";
import { isOrderType, isUnpaidOrder, pos, usePos, type OrderLine } from "@/lib/pos-store";
import { stationHistory, stationRail, type StationKind } from "@/lib/device";
import { Button } from "@/components/ui/button";
import { useT, type TKey } from "@/lib/i18n";

const labelKey: Record<StationKind, TKey> = {
  bar: "barDisplay",
  kitchen: "kitchenDisplay",
  all: "activeOrders",
};

const URGENT_MINUTES = 10;
const clock = (at: number) =>
  new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function TicketLines({ lines, large = false }: { lines: OrderLine[]; large?: boolean }) {
  const { t } = useT();
  return (
    <ul className={large ? "space-y-3" : "space-y-1"}>
      {lines.map((l, i) => (
        <li
          key={i}
          className={
            large ? "text-[23px] font-bold leading-tight" : "text-base font-semibold leading-snug"
          }
        >
          <span className="font-extrabold tabular-nums text-primary">{l.qty}×</span>{" "}
          <bdi>{l.name}</bdi>
          {l.addons && l.addons.length > 0 && (
            <span className="mt-1 flex flex-wrap gap-1">
              {l.addons.map((a) => (
                <span
                  key={a.id}
                  className="rounded-md bg-accent px-1.5 py-0.5 text-xs font-semibold text-accent-foreground"
                >
                  <bdi>{a.label}</bdi>
                </span>
              ))}
            </span>
          )}
          {l.note && (
            <span
              dir="auto"
              className="mt-1 block whitespace-pre-wrap break-words border-s-2 border-primary ps-2 text-start text-sm font-semibold text-accent-foreground"
            >
              {t("specialRequest")}: {l.note}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * Station ticket rail used by Bar (/bar, drinks only), Kitchen
 * (/kitchen, pastry & food only) and the cashier's Active Orders
 * (/orders, everything). Retail lines show on neither station — the
 * cashier hands them over at the counter.
 *
 * One rail, left to right, oldest (next to make) first. There is no
 * "Ready" window: one "Mark Ready" tap finishes this station's ticket
 * and moves it to the station History, where Recall brings it back if
 * it was removed unintentionally. Completion is per station, so a
 * mixed order stays on the other station's rail until that station
 * also marks it ready.
 */
export function StationDisplay({ station }: { station: StationKind }) {
  const orders = usePos((s) => s.orders);
  const products = usePos((s) => s.products);
  const { t } = useT();
  const [view, setView] = useState<"rail" | "history">("rail");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(i);
  }, []);

  const rail = stationRail(orders, products, station);
  const history = stationHistory(orders, products, station, now);

  const historyButton = (
    <Button
      variant="secondary"
      onClick={() => setView(view === "history" ? "rail" : "history")}
      className="gap-1.5 px-2.5 sm:px-3"
      aria-pressed={view === "history"}
    >
      <HistoryIcon />
      <span className="hidden sm:inline">{t("history")}</span>
      <span className="grid min-w-5 place-items-center rounded-full bg-shell px-1 text-[11px] font-extrabold tabular-nums text-shell-foreground">
        {history.length}
      </span>
    </Button>
  );

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      {station === "all" ? (
        <>
          <TopNav />
          <div className="flex items-center gap-2 bg-shell px-4 pb-2.5 text-shell-foreground">
            <span className="inline-flex items-center gap-2 rounded-full bg-shell-2 px-3 py-1 text-sm font-bold">
              <span className="size-2.5 rounded-[3px] bg-warning" />
              {t("Pending")} <span className="tabular-nums">{rail.length}</span>
            </span>
            <span className="ms-auto">{historyButton}</span>
          </div>
        </>
      ) : (
        <DeviceHeader labelKey={labelKey[station]} actions={historyButton} />
      )}

      {view === "rail" ? (
        <main className="flex-1 p-4">
          {rail.length ? (
            <div className="mx-auto grid w-full max-w-[1680px] grid-cols-[repeat(auto-fit,minmax(min(248px,100%),1fr))] items-stretch gap-4">
              {rail.map(({ order: o, lines }) => {
                const elapsedMin = Math.max(0, Math.floor((now - o.createdAt) / 60000));
                const urgent = elapsedMin >= URGENT_MINUTES;
                return (
                  <article
                    key={o.id}
                    className="flex min-h-[440px] animate-pop flex-col overflow-hidden rounded-[20px] border border-border bg-card shadow-card"
                  >
                    <div
                      className={`flex min-h-16 items-stretch ${urgent ? "bg-destructive text-destructive-foreground" : "bg-warning text-foreground"}`}
                    >
                      <span className="flex items-center border-e-2 border-foreground/25 px-4 font-display text-[34px] font-extrabold leading-none tabular-nums">
                        {o.number}
                      </span>
                      <span className="flex items-center px-3.5 text-lg font-extrabold uppercase tracking-wide">
                        {isOrderType(o.orderType) ? t(o.orderType) : t("notSpecified")}
                      </span>
                      {isUnpaidOrder(o) && (
                        <span className="ms-auto me-3 self-center rounded-full bg-foreground/15 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide">
                          {t("unpaid")}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2.5 border-b border-border px-4 py-2.5 text-sm font-bold text-muted-foreground">
                      <span className="tabular-nums">{clock(o.createdAt)}</span>
                      {o.pagerNumber?.trim() && (
                        <span>
                          {t("pagerNo")} <bdi>{o.pagerNumber}</bdi>
                        </span>
                      )}
                      <span
                        className={`ms-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[15px] font-extrabold tabular-nums ${urgent ? "bg-destructive/10 text-destructive" : "bg-accent text-accent-foreground"}`}
                      >
                        {urgent && (
                          <span className="size-2 animate-pulse rounded-full bg-destructive" />
                        )}
                        {t("min", { n: elapsedMin })}
                      </span>
                    </div>
                    <div className="px-4 py-3.5">
                      <TicketLines lines={lines} large />
                    </div>
                    <button
                      type="button"
                      onClick={() => pos.markReady(o.id, station)}
                      className="mx-3.5 mb-3.5 mt-auto flex min-h-[78px] touch-manipulation flex-col items-center justify-center rounded-2xl bg-shell px-3 py-3 text-shell-foreground transition active:bg-primary active:text-primary-foreground"
                    >
                      <span className="font-display text-[28px] font-extrabold leading-tight tracking-wide">
                        {t("markReady")}
                      </span>
                      <span className="text-[13px] font-bold tracking-wide text-primary">
                        {t("markReadySub")}
                      </span>
                    </button>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="grid flex-1 place-items-center py-16 text-center">
              <div>
                <p className="text-lg font-bold text-muted-foreground">{t("noOrders")}</p>
                {history.length > 0 && (
                  <Button variant="secondary" className="mt-4" onClick={() => setView("history")}>
                    {t("history")} ({history.length})
                  </Button>
                )}
              </div>
            </div>
          )}
        </main>
      ) : (
        <main className="flex-1 p-4">
          <div className="mx-auto w-full max-w-[980px]">
            <div className="mb-3.5 flex flex-wrap items-center gap-3">
              <h2 className="font-display text-2xl font-extrabold">
                {t("history")} — {t(labelKey[station])}
              </h2>
              <Button className="ms-auto gap-1.5" onClick={() => setView("rail")}>
                <ArrowLeft className="rtl:rotate-180" />
                {t("backToMain")}
              </Button>
            </div>
            {history.length ? (
              <div className="grid gap-3">
                {history.map(({ order: o, lines, finishedAt }) => (
                  <article
                    key={o.id}
                    className="flex flex-wrap items-center gap-4 rounded-[18px] border border-border bg-card px-4 py-4 shadow-card"
                  >
                    <div className="min-w-0 flex-1 basis-80">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-display text-xl font-extrabold tabular-nums">
                          #{o.number}
                        </span>
                        <span className="text-[15px] font-extrabold uppercase tracking-wide text-muted-foreground">
                          {isOrderType(o.orderType) ? t(o.orderType) : t("notSpecified")}
                        </span>
                        <span className="rounded-full bg-shell px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-primary">
                          {t("Done")}
                        </span>
                        {isUnpaidOrder(o) && (
                          <span className="rounded-full bg-destructive px-2 py-0.5 text-[11px] font-bold uppercase text-destructive-foreground">
                            {t("unpaid")}
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5">
                        <TicketLines lines={lines} />
                      </div>
                      <p className="mt-1.5 text-[13px] font-semibold tabular-nums text-muted-foreground">
                        {t("orderTime")} {clock(o.createdAt)} · {t("finishedTime")}{" "}
                        {clock(finishedAt)} ·{" "}
                        {t("tookMin", {
                          n: Math.max(0, Math.round((finishedAt - o.createdAt) / 60000)),
                        })}
                        {o.pagerNumber?.trim() ? (
                          <>
                            {" "}
                            · {t("pagerNo")} <bdi>{o.pagerNumber}</bdi>
                          </>
                        ) : null}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        pos.recallStationTicket(o.id, station);
                        setView("rail");
                      }}
                      className="flex touch-manipulation items-center gap-2 rounded-[14px] bg-primary px-5 py-3.5 text-base font-extrabold text-primary-foreground transition active:scale-[.98]"
                    >
                      <Undo2 className="size-5 rtl:-scale-x-100" />
                      {t("recall")}
                    </button>
                  </article>
                ))}
              </div>
            ) : (
              <p className="py-16 text-center font-semibold text-muted-foreground">
                {t("noHistoryTickets")}
              </p>
            )}
          </div>
        </main>
      )}
    </div>
  );
}

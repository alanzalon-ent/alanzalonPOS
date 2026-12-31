import { useEffect, useState } from "react";
import { ArrowLeft, History as HistoryIcon, Undo2 } from "lucide-react";
import { TopNav } from "./TopNav";
import { DeviceHeader } from "./DeviceHeader";
import { getStations, isUnpaidOrder, pos, usePos, type OrderLine } from "@/lib/pos-store";
import { stationHistory, stationRail } from "@/lib/device";
import { sendLocalStationAction } from "@/lib/local-transport";
import { useCloudPos } from "./CloudPosProvider";
import { useStationSession } from "@/lib/station-session";
import { OrderMetadata } from "./OrderMetadata";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n";

const clock = (at: number) =>
  new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/**
 * Every ticket card is the same size: one fixed, taller height at
 * each breakpoint, whatever the content. The item list flexes and
 * scrolls inside the card, so the action bar stays pinned at the
 * bottom and cards never grow unevenly (e.g. a pager line).
 */
const ticketCardClass =
  "flex h-[400px] w-full flex-col items-stretch justify-start rounded-xl bg-card p-4 text-start shadow-card sm:h-[440px] md:h-[460px] md:p-5 xl:h-[480px]";

function TicketLines({ lines }: { lines: OrderLine[] }) {
  const { t } = useT();
  return (
    <ul className="mt-2 space-y-2.5 text-[15px] md:text-base">
      {lines.map((l, i) => (
        <li key={i}>
          <b>{l.qty}×</b> {l.name}
          {l.addons && l.addons.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {l.addons.map((a) => (
                <span
                  key={a.id}
                  className="rounded-md bg-accent px-1.5 py-0.5 text-xs font-semibold text-accent-foreground"
                >
                  <bdi>{a.label}</bdi>
                </span>
              ))}
            </div>
          )}
          {l.note && (
            <p
              dir="auto"
              className="mt-1 whitespace-pre-wrap break-words border-s-2 border-primary ps-2 text-start font-semibold text-accent-foreground"
            >
              {t("specialRequest")}: {l.note}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * Shared station queue for every client-configured station
 * (/station/<id>, plus legacy /bar and /kitchen) and the cashier's
 * Active Orders (/orders, everything). Which lines appear is decided
 * by the station's On product toggles in Admin -> Stations;
 * lines matching no station show only in Active Orders.
 *
 * One list, left to right, oldest (next to make) first, with no
 * "Ready" window. One "Mark Ready" button tap finishes this
 * station's ticket and moves it to the station History, where Recall
 * brings it back if it was removed unintentionally. Completion is
 * per station, so a mixed order stays on other stations' lists
 * until they also mark it ready.
 */
export function StationDisplay({ stationId }: { stationId: string }) {
  const orders = usePos((s) => s.orders);
  const products = usePos((s) => s.products);
  const settings = usePos((s) => s.settings);
  const stations = getStations(settings);
  const station = stationId === "all" ? "all" : stations.find((s) => s.id === stationId);
  const { business } = useCloudPos();
  const stationSession = useStationSession();
  const businessId = business?.id ?? stationSession?.businessId;
  const { t } = useT();
  const [view, setView] = useState<"rail" | "history">("rail");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(i);
  }, []);

  const rail = station ? stationRail(orders, products, station, stations) : [];
  const history = station ? stationHistory(orders, products, station, now, stations) : [];
  const inHistory = view === "history";

  return (
    <div className="min-h-screen bg-shell">
      {stationId === "all" ? <TopNav /> : <DeviceHeader label={station && station !== "all" ? t("stationDisplay", { name: station.name }) : t("stationDisplay", { name: "" })} />}
      <main className="p-3 sm:p-4 md:p-5">
        {!station ? (
          <section className="rounded-2xl bg-shell-2 p-3">
            <p className="py-8 text-center text-sm text-shell-muted">{t("stationNotFound")}</p>
          </section>
        ) : (
        <section className="rounded-2xl bg-shell-2 p-3 md:p-4">
          <h2 className="mb-3 flex items-center gap-2 px-1 font-display font-semibold text-shell-foreground">
            <span className={`size-2.5 rounded-full ${inHistory ? "bg-success" : "bg-warning"}`} />
            {inHistory ? t("history") : t("Pending")}
            <span className="text-sm text-shell-muted">
              {inHistory ? history.length : rail.length}
            </span>
            <Button
              variant="secondary"
              onClick={() => setView(inHistory ? "rail" : "history")}
              className="ms-auto min-h-11 gap-1.5 px-4"
              aria-pressed={inHistory}
            >
              {inHistory ? <ArrowLeft className="rtl:rotate-180" /> : <HistoryIcon />}
              {inHistory ? t("backToMain") : `${t("history")} (${history.length})`}
            </Button>
          </h2>

          {!inHistory ? (
            rail.length ? (
              <div className="grid gap-3 sm:grid-cols-2 md:gap-4 lg:grid-cols-3 xl:grid-cols-4">
                {rail.map(({ order: o, lines }) => (
                  <div key={o.id} className={`${ticketCardClass} animate-pop`}>
                    <div className="flex shrink-0 items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-display text-xl font-bold md:text-2xl">#{o.number}</span>
                        {isUnpaidOrder(o) && (
                          <span className="rounded-full bg-destructive px-2 py-0.5 text-[11px] font-bold uppercase text-destructive-foreground">
                            {t("unpaid")}
                          </span>
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {t("min", { n: Math.max(0, Math.floor((now - o.createdAt) / 60000)) })}
                      </span>
                    </div>
                    <div className="mt-2 shrink-0 border-b pb-2">
                      <OrderMetadata order={o} />
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto">
                      <TicketLines lines={lines} />
                    </div>
                    <Button
                      variant="ghost"
                      onClick={() => {
                        const at = Date.now();
                        pos.markReady(o.id, stationId, at);
                        if (businessId && stationId !== "all") {
                          sendLocalStationAction({ type: "markReady", orderId: o.id, stationId, at, businessId });
                        }
                      }}
                      className="mt-3 flex h-auto min-h-14 w-full shrink-0 items-center justify-center rounded-lg bg-warning py-3 text-base font-bold text-foreground transition active:scale-[.98]"
                    >
                      {t("markReady")}
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="py-8 text-center text-sm text-shell-muted">{t("noOrders")}</p>
            )
          ) : history.length ? (
            <div className="grid gap-3 sm:grid-cols-2 md:gap-4 lg:grid-cols-3 xl:grid-cols-4">
              {history.map(({ order: o, lines, finishedAt }) => (
                <div key={o.id} className={`${ticketCardClass} animate-pop`}>
                  <div className="flex shrink-0 items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-display text-xl font-bold md:text-2xl">#{o.number}</span>
                      {isUnpaidOrder(o) && (
                        <span className="rounded-full bg-destructive px-2 py-0.5 text-[11px] font-bold uppercase text-destructive-foreground">
                          {t("unpaid")}
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {t("finishedTime")} {clock(finishedAt)}
                    </span>
                  </div>
                  <div className="mt-2 shrink-0 border-b pb-2">
                    <OrderMetadata order={o} />
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto">
                    <TicketLines lines={lines} />
                  </div>
                  <p className="mt-2 shrink-0 text-xs text-muted-foreground">
                    {t("orderTime")} {clock(o.createdAt)} ·{" "}
                    {t("tookMin", {
                      n: Math.max(0, Math.round((finishedAt - o.createdAt) / 60000)),
                    })}
                  </p>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      pos.recallStationTicket(o.id, stationId);
                      if (businessId && stationId !== "all") {
                        sendLocalStationAction({ type: "recall", orderId: o.id, stationId, at: Date.now(), businessId });
                      }
                      setView("rail");
                    }}
                    className="mt-3 flex h-auto min-h-14 w-full shrink-0 items-center justify-center gap-1.5 rounded-lg bg-success py-3 text-base font-bold text-foreground transition active:scale-[.98]"
                  >
                    <Undo2 className="size-4 rtl:-scale-x-100" />
                    {t("recall")}
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-shell-muted">{t("noHistoryTickets")}</p>
          )}
        </section>
        )}
      </main>
    </div>
  );
}

import { useEffect, useState } from "react";
import { TopNav } from "./TopNav";
import { DeviceHeader } from "./DeviceHeader";
import { isUnpaidOrder, pos, usePos, type Order } from "@/lib/pos-store";
import { stationOrders, type StationKind } from "@/lib/device";
import { OrderMetadata } from "./OrderMetadata";
import { Button } from "@/components/ui/button";
import { useT, type TKey } from "@/lib/i18n";

const cols: { status: Order["status"]; tone: string; action: TKey }[] = [
  { status: "Pending", tone: "bg-warning", action: "start" },
  { status: "Preparing", tone: "bg-info", action: "markReady" },
  { status: "Ready", tone: "bg-success", action: "tapDone" },
];

const labelKey: Record<StationKind, TKey> = {
  bar: "barDisplay",
  kitchen: "kitchenDisplay",
  all: "activeOrders",
};

/**
 * Shared station queue used by Bar (/bar, drinks only), Kitchen
 * (/kitchen, pastry & food only) and the cashier's Active Orders
 * (/orders, everything). Retail lines show on neither station — the
 * cashier hands them over at the counter.
 *
 * Tapping a card advances the whole order's status
 * (Pending -> Preparing -> Ready -> Done); stations share one order
 * status in this phase.
 */
export function StationDisplay({ station }: { station: StationKind }) {
  const orders = usePos((s) => s.orders);
  const products = usePos((s) => s.products);
  const { t } = useT();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(i); }, []);

  const entries = stationOrders(orders, products, station);

  return (
    <div className="min-h-screen bg-shell">
      {station === "all" ? <TopNav /> : <DeviceHeader labelKey={labelKey[station]} />}
      <main className="grid gap-4 p-4 md:grid-cols-3">
        {cols.map((c) => {
          const list = entries.filter((e) => e.order.status === c.status).reverse();
          return (
            <section key={c.status} className="rounded-2xl bg-shell-2 p-3">
              <h2 className="mb-3 flex items-center gap-2 px-1 font-display font-semibold text-shell-foreground">
                <span className={`size-2.5 rounded-full ${c.tone}`} />{t(c.status as TKey)}<span className="ms-auto text-sm text-shell-muted">{list.length}</span>
              </h2>
              <div className="space-y-3">
                {list.map(({ order: o, lines }) => (
                  <Button variant="ghost" key={o.id} onClick={() => pos.advance(o.id)} className="block h-auto w-full animate-pop whitespace-normal rounded-xl bg-card p-4 text-start shadow-card transition active:scale-[.98]">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-display text-xl font-bold">#{o.number}</span>
                        {isUnpaidOrder(o) && <span className="rounded-full bg-destructive px-2 py-0.5 text-[11px] font-bold uppercase text-destructive-foreground">{t("unpaid")}</span>}
                      </div>
                      <span className="text-xs text-muted-foreground">{t("min", { n: Math.max(0, Math.floor((now - o.createdAt) / 60000)) })}</span>
                    </div>
                    <div className="mt-2 border-b pb-2"><OrderMetadata order={o} /></div>
                    <ul className="mt-2 space-y-2 text-sm">{lines.map((l, i) => <li key={i}><b>{l.qty}×</b> {l.name}{l.addons && l.addons.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{l.addons.map((a) => <span key={a.id} className="rounded-md bg-accent px-1.5 py-0.5 text-xs font-semibold text-accent-foreground"><bdi>{a.label}</bdi></span>)}</div>}{l.note && <p dir="auto" className="mt-1 whitespace-pre-wrap break-words border-s-2 border-primary ps-2 text-start font-semibold text-accent-foreground">{t("specialRequest")}: {l.note}</p>}</li>)}</ul>
                    <div className={`mt-3 rounded-lg py-2 text-center text-sm font-bold ${c.tone} text-foreground`}>{t(c.action)}</div>
                  </Button>
                ))}
                {!list.length && <p className="py-8 text-center text-sm text-shell-muted">{t("noOrders")}</p>}
              </div>
            </section>
          );
        })}
      </main>
    </div>
  );
}

import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Search, Minus, Plus, Trash2, PauseCircle, XCircle, ShoppingBag, ChefHat, SlidersHorizontal, Lock } from "lucide-react";
import { TopNav } from "@/components/pos/TopNav";
import { CheckoutModal } from "@/components/pos/CheckoutModal";
import { OpenShiftForm } from "@/components/pos/ShiftModal";
import { SpecialRequestModal } from "@/components/pos/SpecialRequestModal";
import { computeTotals, getVatIncluded, getVatRate, isUnpaidOrder, lineUnitPrice, peso, pos, usePos, ORDER_TYPES, type Category, type Order } from "@/lib/pos-store";
import { Button } from "@/components/ui/button";
import { fetchProducts } from "@/lib/pos-api";
import { useT } from "@/lib/i18n";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Cashier — Alanzalon Enterprise POS" },
      { name: "description", content: "Fast touch-friendly cashier for cafes, restaurants and retail shops." },
      { property: "og:title", content: "Cashier — Alanzalon Enterprise POS" },
      { property: "og:description", content: "Fast touch-friendly cashier for cafes, restaurants and retail shops." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Cashier,
});

const cats: ("All" | Category)[] = ["All", "Coffee", "Non-Coffee", "Pastries", "Meals", "Retail"];

function Cashier() {
  const products = usePos((s) => s.products);
  const cart = usePos((s) => s.cart);
  const held = usePos((s) => s.held);
  const orders = usePos((s) => s.orders);
  const discountOn = usePos((s) => s.discountOn);
  const settings = usePos((s) => s.settings);
  const orderType = usePos((s) => s.orderType);
  const pagerNumber = usePos((s) => s.pagerNumber);
  const activeShift = usePos((s) => s.activeShift);
  const [cat, setCat] = useState<(typeof cats)[number]>("All");
  const [q, setQ] = useState("");
  const [charging, setCharging] = useState(false);
  const [settlingOrder, setSettlingOrder] = useState<Order | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [kitchenBanner, setKitchenBanner] = useState<string | null>(null);
  const { t: tr } = useT();

  useEffect(() => { fetchProducts().then((p) => p && pos.setProducts(p)).catch(() => pos.setConnected(false)); }, []);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return products.filter((p) => (cat === "All" || p.category === cat) && (!s || p.name.toLowerCase().includes(s) || p.barcode.includes(s)));
  }, [products, cat, q]);
  const vatRate = getVatRate(settings);
  const vatIncluded = getVatIncluded(settings);
  const t = computeTotals(cart, discountOn, vatRate, vatIncluded);
  const unpaidOrders = useMemo(() => orders.filter(isUnpaidOrder), [orders]);
  const editingLine = editingItemId ? cart.find((l) => l.product.id === editingItemId) ?? null : null;

  const onSearchKey = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") { const hit = products.find((p) => p.barcode === q.trim()); if (hit) { pos.add(hit); setQ(""); } }
  };

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background">
      <TopNav />
      {!activeShift ? (
        <main className="grid min-h-0 flex-1 place-items-center overflow-y-auto p-4">
          <div className="w-full max-w-md rounded-2xl bg-card p-6 shadow-card sm:p-8">
            <div className="mb-5 text-center">
              <Lock className="mx-auto size-12 text-primary" />
              <h2 className="mt-3 font-display text-2xl font-bold">{tr("shiftClosed")}</h2>
              <p className="mt-1.5 text-sm text-muted-foreground">{tr("shiftClosedHint")}</p>
            </div>
            <OpenShiftForm />
          </div>
        </main>
      ) : (
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        <section className="min-h-0 min-w-0 flex-1 overflow-y-auto p-3 sm:p-4 md:basis-[62%] md:p-5 xl:basis-[68%]">
          <div className="relative">
            <Search className="absolute start-3.5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onSearchKey} placeholder={tr("searchProduct")}
              className="min-h-12 w-full rounded-xl border bg-card py-3 ps-11 pe-4 text-base shadow-card outline-none focus:ring-2 focus:ring-ring" />
          </div>
          <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
            {cats.map((c) => (
              <button key={c} onClick={() => setCat(c)}
                className={`min-h-11 shrink-0 rounded-full px-5 py-2.5 text-[15px] md:min-h-12 font-semibold transition ${cat === c ? "bg-shell text-shell-foreground" : "bg-card text-muted-foreground shadow-card hover:text-foreground"}`}>{tr(c)}</button>
            ))}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 lg:grid-cols-4 2xl:grid-cols-5">
            {list.map((p) => {
              const out = p.stock <= 0;
              return (
                <button key={p.id} disabled={out} onClick={() => pos.add(p)}
                  className="group flex min-h-11 flex-col rounded-2xl bg-card p-3 md:p-4 text-start shadow-card transition active:scale-[.97] enabled:hover:-translate-y-0.5 disabled:opacity-50">
                  <div className="relative grid aspect-[16/10] place-items-center rounded-xl bg-accent text-5xl transition group-hover:scale-[1.02]">
                    {p.emoji}
                    <span className={`absolute end-2 top-2 rounded-full px-2 py-0.5 text-[11px] font-bold ${out ? "bg-destructive text-destructive-foreground" : p.stock < 10 ? "bg-warning text-foreground" : "bg-card text-muted-foreground"}`}>
                      {out ? tr("soldOut") : tr("left", { n: p.stock })}
                    </span>
                  </div>
                  <div className="mt-2.5 line-clamp-1 text-[15px] font-semibold md:text-base">{p.name}</div>
                  <div className="font-display text-lg font-bold text-primary md:text-xl tabular">{peso(p.price)}</div>
                </button>
              );
            })}
            {!list.length && <p className="col-span-full py-12 text-center text-muted-foreground">{tr("noProducts")}</p>}
          </div>
        </section>

        {/* Current order panel: fixed header/order-type/pager on top, the
            item list is the only scroll region, totals/actions pinned at
            the bottom — so chosen items are always visible on short
            tablet-landscape and phone-portrait viewports. On phones the
            panel takes the lower 68dvh and the product grid scrolls above
            it; overflow-y-auto here is only a fallback for extremely short
            viewports so the pinned totals stay reachable instead of clipped. */}
        <aside className="flex h-[68dvh] min-h-0 shrink-0 flex-col overflow-y-auto border-t bg-card md:h-auto md:basis-[38%] md:border-s md:border-t-0 xl:basis-[32%]">
          <div className="flex shrink-0 items-center justify-between border-b px-4 py-2">
            <h2 className="font-display font-semibold">{tr("currentOrder")}</h2>
            <span className="text-sm text-muted-foreground">{tr("items", { n: t.items })}</span>
          </div>
          <div className="shrink-0 space-y-2 border-b px-4 py-2">
            <fieldset>
              <legend className="sr-only">{tr("orderType")} *</legend>
              <div className="flex items-center gap-2">
                <span aria-hidden="true" className="shrink-0 text-sm font-semibold">{tr("orderType")} <span className="text-destructive">*</span></span>
                <div className="grid min-w-0 flex-1 grid-cols-3 gap-2">
                  {ORDER_TYPES.map((type) => <Button key={type} variant={orderType === type ? "default" : "outline"} aria-pressed={orderType === type} onClick={() => pos.setOrderType(type)} className="h-auto min-h-11 whitespace-normal px-1.5 text-sm md:min-h-12">{tr(type)}</Button>)}
                </div>
              </div>
            </fieldset>
            <div className="flex items-center gap-2"><label htmlFor="pager-number" className="shrink-0 text-sm font-medium">{tr("pagerNo")} <span className="text-muted-foreground">{tr("optional")}</span></label>
              <input id="pager-number" dir="auto" inputMode="numeric" value={pagerNumber} onChange={(e) => pos.setPagerNumber(e.target.value)} className="min-h-11 min-w-0 flex-1 rounded-lg border bg-background px-3 py-2 text-base outline-none focus:ring-2 focus:ring-ring" />
            </div>
          </div>
          <div className="min-h-24 flex-1 overflow-y-auto px-4">
            {held.length > 0 && (
              <div className="-mx-4 flex gap-2 overflow-x-auto border-b px-4 py-1.5">
                {held.map((h, i) => (
                  <button key={h.id} onClick={() => pos.recall(h.id)} className="flex min-h-10 shrink-0 items-center rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold">{tr("held", { n: held.length - i })} · {h.lines.length}</button>
                ))}
              </div>
            )}
            {unpaidOrders.length > 0 && (
              <div className="-mx-4 border-b bg-destructive/10 px-4 py-1.5">
                <p className="mb-1 text-xs font-bold uppercase tracking-wide text-destructive">{tr("unpaidOrders")} ({unpaidOrders.length})</p>
                <div className="flex gap-2 overflow-x-auto pb-0.5">
                  {unpaidOrders.map((o) => (
                    <button key={o.id} type="button" onClick={() => setSettlingOrder(o)}
                      className="flex min-h-10 shrink-0 items-center rounded-lg border border-destructive/30 bg-card px-3.5 py-2 text-xs font-semibold text-foreground shadow-card transition hover:border-destructive">
                      #{o.number} · {peso(o.total, o.currency ?? settings.currency)}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {!cart.length ? (
              <div className="flex flex-col items-center py-6 text-muted-foreground"><ShoppingBag className="size-10 opacity-40" /><p className="mt-2 text-sm">{tr("tapToAdd")}</p></div>
            ) : cart.map((line) => {
              const { product: p, qty, addons, note } = line;
              const unitPrice = lineUnitPrice(line);
              return (
                <div key={p.id} className="flex items-start gap-2 border-b py-2.5 last:border-0">
                  <button type="button" onClick={() => setEditingItemId(p.id)} aria-label={tr("specialRequestFor", { name: p.name })}
                    className="min-w-0 flex-1 rounded-lg px-1.5 py-1 text-start transition hover:bg-muted/70">
                    <div className="truncate text-[15px] font-medium">{p.name}</div>
                    <div className="text-xs text-muted-foreground tabular">{peso(unitPrice)} · <span className="font-semibold text-foreground">{peso(unitPrice * qty)}</span></div>
                    {addons && addons.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {addons.map((a) => (
                          <span key={a.id} className="inline-flex items-center rounded-md bg-accent px-1.5 py-0.5 text-[11px] font-medium text-accent-foreground">
                            <bdi>{a.label}</bdi>{a.price > 0 && <span className="ms-1 tabular">+{peso(a.price)}</span>}
                          </span>
                        ))}
                      </div>
                    )}
                    {note && <p dir="auto" className="mt-1 line-clamp-2 whitespace-pre-wrap break-words text-xs font-medium text-primary">{note}</p>}
                    {!addons?.length && !note && <span className="mt-1 inline-flex items-center gap-1 text-[11px] text-muted-foreground"><SlidersHorizontal className="size-3" />{tr("tapForRequest")}</span>}
                  </button>
                  <div className="flex shrink-0 items-center rounded-lg bg-secondary">
                    <button type="button" aria-label={tr("decrease")} onClick={() => pos.setQty(p.id, qty - 1)} className="grid size-11 place-items-center"><Minus className="size-5" /></button>
                    <span className="w-7 text-center text-base font-bold tabular">{qty}</span>
                    <button type="button" aria-label={tr("increase")} onClick={() => pos.setQty(p.id, qty + 1)} className="grid size-11 place-items-center"><Plus className="size-5" /></button>
                  </div>
                  <button type="button" aria-label={tr("remove")} onClick={() => pos.remove(p.id)} className="grid size-11 shrink-0 place-items-center text-muted-foreground hover:text-destructive"><Trash2 className="size-5" /></button>
                </div>
              );
            })}
          </div>
          <div className="sticky bottom-0 z-10 shrink-0 space-y-1.5 border-t bg-secondary px-4 py-3 text-sm tabular">
            {settings.itemDiscounts && (
              <div className="flex gap-2">
                <Toggle on={discountOn} onClick={pos.toggleDiscount}>{tr("seniorDiscount")}</Toggle>
              </div>
            )}
            {/* Computation breakdown (subtotal/discount/VAT) is shown only
                on the receipt; Cashier shows the Total only. */}
            <div className="flex items-end justify-between">
              <span className="font-semibold">{tr("total")}</span>
              <span className="font-display text-2xl font-bold leading-none">{peso(t.total)}</span>
            </div>
            {kitchenBanner && <p role="status" className="rounded-lg bg-warning/20 px-3 py-1.5 text-xs font-semibold text-foreground">{kitchenBanner}</p>}
            {cart.length > 0 && !orderType && <p className="text-[11px] leading-tight text-destructive">{tr("selectOrderType")}</p>}
            <div className="grid grid-cols-3 gap-2">
              <button disabled={!cart.length} onClick={pos.hold} className="flex min-h-12 items-center justify-center gap-1 rounded-xl border bg-card px-1 py-2 font-semibold disabled:opacity-40"><PauseCircle className="size-4 shrink-0" />{tr("hold")}</button>
              <button disabled={!cart.length} onClick={pos.clear} className="flex min-h-12 items-center justify-center gap-1 rounded-xl border bg-card px-1 py-2 font-semibold text-destructive disabled:opacity-40"><XCircle className="size-4 shrink-0" />{tr("cancel")}</button>
              <Button type="button" variant="outline" disabled={!cart.length || !orderType}
                onClick={() => { try { const order = pos.sendToKitchen(); setKitchenBanner(tr("sentUnpaid", { n: order.number })); } catch (e) { setKitchenBanner(e instanceof Error ? e.message : tr("shiftClosedHint")); } }}
                className="h-auto min-h-12 gap-1 whitespace-normal rounded-xl border-2 border-warning bg-warning/15 px-1 py-2 text-xs font-bold leading-tight text-foreground transition hover:bg-warning/25 disabled:opacity-40">
                <ChefHat className="size-4 shrink-0" />{tr("sendToKitchen")}
              </Button>
            </div>
            <Button disabled={!cart.length || !orderType} onClick={() => setCharging(true)}
              className="h-auto min-h-14 w-full rounded-xl bg-success py-3.5 text-lg font-bold text-success-foreground shadow-charge transition enabled:hover:brightness-105 enabled:active:scale-[.99] disabled:opacity-40">
              {tr("charge")} {cart.length > 0 && peso(t.total)}
            </Button>
          </div>
        </aside>
      </main>
      )}
      {charging && <CheckoutModal total={t.total} onClose={() => setCharging(false)} />}
      {settlingOrder && <CheckoutModal orderToSettle={settlingOrder} onClose={() => setSettlingOrder(null)} />}
      {editingLine && <SpecialRequestModal line={editingLine} onClose={() => setEditingItemId(null)} />}
    </div>
  );
}

function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button onClick={onClick} className={`min-h-11 flex-1 rounded-lg border px-2 py-2 text-sm font-semibold transition ${on ? "border-primary bg-accent text-accent-foreground" : "bg-card text-muted-foreground"}`}>{children}</button>;
}

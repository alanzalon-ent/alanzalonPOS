import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { useT, type TKey } from "@/lib/i18n";
import { Building2, Boxes, Users, Contact, LockKeyhole, Plus, Pencil, Trash2, Save, ArrowLeft, Upload, Loader2, ImageOff, ChefHat } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useCloudPos } from "./CloudPosProvider";
import { LocalConnectionCard } from "./LocalConnection";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { CATEGORIES, getPosState, getSpecialRequests, getStations, getVatRate, peso, pos, stationEffectiveProductIds, toggleStationProductSelection, usePos, validAdminPin, vatPercent, type Product, type Category, type Currency, type SpecialRequestPreset, type StationConfig } from "@/lib/pos-store";
import { applyReminderClient, reminderMenu } from "@/lib/reminder-client";

// POS Settings no longer lives inside Admin: it was merged into the
// single "POS Settings / Reports" surface outside Admin (⋯ menu, still
// behind the Admin PIN) so there is only one copy of those settings.
const sections = [
  { name: "Store Details", icon: Building2 },
  { name: "Product Details & Inventory", icon: Boxes },
  { name: "Stations", icon: ChefHat },
  { name: "Staffs Management", icon: Users },
  { name: "Customer Details", icon: Contact },
] as const;

export function AdminPanel({ onClose }: { onClose: () => void }) {
  const { t, dir } = useT();
  const [unlocked, setUnlocked] = useState(false);
  const [tab, setTab] = useState<(typeof sections)[number]["name"]>("Store Details");
  const store = usePos((s) => s.store);
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent dir={dir} className={unlocked ? "flex h-[min(780px,92dvh)] w-[calc(100%-1.5rem)] max-w-5xl flex-col gap-0 overflow-hidden rounded-lg p-0" : "w-[calc(100%-1.5rem)] max-w-sm rounded-lg"}>
      {!unlocked
        ? <AdminPinForm title={t("adminAccess")} description={store.name} pinId="admin-pin" unlockLabel={t("unlock")} onUnlock={() => setUnlocked(true)} />
        : <>
        <header className="border-b px-5 py-4 pe-12"><DialogTitle className="font-display">{t("administration")}</DialogTitle><DialogDescription className="mt-1 truncate">{store.name} · Alanzalon Enterprise</DialogDescription></header>
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <nav aria-label={t("adminSections")} className="flex shrink-0 gap-1 overflow-x-auto border-b bg-secondary/50 p-2 md:w-56 md:flex-col md:border-e md:border-b-0">
            {sections.map(({ name, icon: Icon }) => <Button key={name} variant={tab === name ? "default" : "ghost"} className="h-auto shrink-0 justify-start whitespace-normal px-3 py-3 text-start md:w-full" onClick={() => setTab(name)}><Icon /><span>{t(name)}</span></Button>)}
          </nav>
          <div className="min-w-0 flex-1 overflow-y-auto p-4 sm:p-6">
            <h2 className="mb-5 font-display text-xl font-semibold">{t(tab)}</h2>
            {tab === "Store Details" && <StoreForm />}
            {tab === "Product Details & Inventory" && <ProductManager />}
            {tab === "Stations" && <StationManager />}
            {tab === "Staffs Management" && <PeopleManager kind="staff" />}
            {tab === "Customer Details" && <PeopleManager kind="customers" />}
          </div>
        </div>
      </>}
    </DialogContent>
  </Dialog>;
}

/**
 * Shared Admin PIN gate (existing PIN mechanism, no new PIN system).
 * Used by Admin itself and by the merged POS Settings / Reports surface
 * outside Admin: the PIN is asked on every opening, before any of the
 * protected content is shown.
 */
export function AdminPinForm({ title, description, pinId, unlockLabel, onUnlock, onCancel }: {
  title: string;
  description: string;
  pinId: string;
  unlockLabel: string;
  onUnlock: () => void;
  onCancel?: () => void;
}) {
  const { t } = useT();
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  return <>
    <div className="mx-auto grid size-14 place-items-center rounded-lg bg-accent text-accent-foreground"><LockKeyhole className="size-7" /></div>
    <DialogTitle className="text-center font-display">{title}</DialogTitle>
    <DialogDescription className="text-center">{description}</DialogDescription>
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (validAdminPin(pin)) { setError(""); onUnlock(); } else { setError(t("wrongPin")); setPin(""); } }}>
      <label className="block text-sm font-medium" htmlFor={pinId}>{t("pin")}</label>
      <Input id={pinId} type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={pin} onChange={(e) => { setPin(e.target.value.replace(/\D/g, "")); setError(""); }} className="h-14 text-center text-2xl" autoFocus />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button className="w-full" type="submit" disabled={pin.length !== 4}><LockKeyhole />{unlockLabel}</Button>
      {onCancel && <Button className="w-full" type="button" variant="ghost" onClick={onCancel}>{t("cancel")}</Button>}
    </form>
  </>;
}

function StoreForm() {
  const { t } = useT();
  const store = usePos((s) => s.store);
  const settings = usePos((s) => s.settings);
  const { business } = useCloudPos();
  const [draft, setDraft] = useState(store);
  const [saved, setSaved] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const fields = [["name", "storeName"], ["owner", "ownerName"], ["address", "address"], ["contact", "contactNumber"], ["instagram", "instagram"]] as const;

  // Logo changes persist immediately through the shared store (and thus the
  // cloud-sync commit), without saving other unsaved draft edits. Uploading
  // also turns ON "Use uploaded logo as app logo" (pos.applyStoreLogo), so
  // the new logo brands the app right away with no extra Settings step.
  function applyLogo(logo: string) {
    setDraft((prev) => ({ ...prev, logo }));
    setLogoFailed(false);
    pos.applyStoreLogo(logo);
  }

  async function handleLogoFile(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) { toast.error(t("logoImageOnly")); return; }
    if (file.size > 10 * 1024 * 1024) { toast.error(t("logoTooLarge")); return; }
    if (!business) { toast.error(t("logoNeedsBusiness")); return; }
    const ext = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "")
      || file.type.split("/").pop()?.replace(/[^a-z0-9]/g, "") || "jpg";
    const path = `${business.id}/logo-${Date.now()}-${crypto.randomUUID()}.${ext}`;
    setUploadingLogo(true);
    try {
      const { error } = await supabase.storage.from("store-assets")
        .upload(path, file, { cacheControl: "3600", upsert: false, contentType: file.type });
      if (error) throw error;
      const { data } = supabase.storage.from("store-assets").getPublicUrl(path);
      applyLogo(data.publicUrl);
      toast.success(t("logoUploaded"));
    } catch (error) {
      console.error(error);
      toast.error(t("logoUploadFailed"));
    } finally {
      setUploadingLogo(false);
      if (logoInputRef.current) logoInputRef.current.value = "";
    }
  }

  return <form onSubmit={(e) => { e.preventDefault(); pos.updateStore({ ...draft, logo: getPosState().store.logo, name: draft.name.trim() }); setSaved(true); }} className="space-y-5">
    <div className="space-y-2">
      <span className="text-sm font-medium">{t("logo")}</span>
      <div className="flex flex-wrap items-center gap-4">
        {draft.logo && !logoFailed
          ? <img src={draft.logo} alt={`${draft.name} logo`} className="size-20 shrink-0 rounded-lg border bg-card object-contain" onError={() => setLogoFailed(true)} />
          : <div className="grid size-20 shrink-0 place-items-center rounded-lg bg-primary font-display text-2xl font-bold text-primary-foreground">{(draft.name || "A").charAt(0).toUpperCase()}</div>}
        <div className="space-y-2">
          {!draft.logo && <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><ImageOff className="size-4" />{t("noLogoYet")}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={uploadingLogo} onClick={() => logoInputRef.current?.click()}>
              {uploadingLogo ? <Loader2 className="animate-spin" /> : <Upload />}{uploadingLogo ? t("uploadingLogo") : t("uploadLogo")}
            </Button>
            {draft.logo && <Button type="button" variant="ghost" className="text-destructive" disabled={uploadingLogo} onClick={() => { applyLogo(""); toast.success(t("logoRemoved")); }}><Trash2 />{t("removeLogo")}</Button>}
          </div>
        </div>
        <input ref={logoInputRef} type="file" accept="image/*" className="hidden" aria-label={t("uploadLogo")} onChange={(e) => void handleLogoFile(e.target.files?.[0])} />
      </div>
    </div>
    <div className="flex items-center justify-between gap-4 border-y py-4">
      <div>
        <label htmlFor="store-logo-as-app-logo-store" className="text-sm font-medium">{t("useStoreLogoAsAppLogo")}</label>
        <p className="mt-0.5 text-xs text-muted-foreground">{t("useStoreLogoAsAppLogoHint")}</p>
      </div>
      <Switch id="store-logo-as-app-logo-store" checked={settings.useStoreLogoAsAppLogo === true} onCheckedChange={(v) => pos.setUseStoreLogoAsAppLogo(v)} />
    </div>
    <div className="grid gap-4 sm:grid-cols-2">{fields.map(([key, label]) => <label key={key} className="space-y-2 text-sm font-medium"><span>{t(label)}</span><Input dir="auto" required={key === "name"} value={draft[key]} onChange={(e) => { setDraft({ ...draft, [key]: e.target.value }); setSaved(false); }} maxLength={200} type={key === "contact" ? "tel" : "text"} /></label>)}</div>
    <div className="flex items-center gap-3"><Button type="submit" disabled={!draft.name.trim() || uploadingLogo}><Save />{t("saveStore")}</Button>{saved && <span role="status" className="text-sm text-success">{t("saved")}</span>}</div>
  </form>;
}

function ProductManager() {
  const { t, tv, dir } = useT();
  const products = usePos((s) => s.products);
  usePos((s) => s.settings.currency);
  const [draft, setDraft] = useState<Product | null>(null);
  const [query, setQuery] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [confirmLoad, setConfirmLoad] = useState(false);
  const blank = (): Product => ({ id: crypto.randomUUID(), name: "", category: "Coffee", price: 0, stock: 0, barcode: "", emoji: "🛍️" });
  const categories: Category[] = ["Coffee", "Non-Coffee", "Pastries", "Meals", "Retail"];
  const units = products.reduce((sum, p) => sum + p.stock, 0);
  const value = products.reduce((sum, p) => sum + p.stock * p.price, 0);
  function save(e: FormEvent) {
    e.preventDefault(); if (!draft || !draft.name.trim()) return;
    if (draft.barcode && products.some((p) => p.id !== draft.id && p.barcode === draft.barcode.trim())) { setMessage(t("barcodeTaken")); return; }
    pos.saveProduct({ ...draft, name: draft.name.trim(), barcode: draft.barcode.trim() }); setDraft(null); setMessage(t("productSaved"));
  }
  return <div className="space-y-5">
    <div><h3 className="mb-3 text-sm font-semibold text-muted-foreground">{t("stockReport")}</h3><div className="grid grid-cols-2 gap-3 border-y py-4 sm:grid-cols-4">{([["products", products.length], ["unitsInStock", units], ["lowOut", products.filter((p) => p.stock < 10).length], ["retailValue", peso(value)]] satisfies [TKey, string | number][]).map(([label, v]) => <div key={label}><p className="text-xs text-muted-foreground">{t(label)}</p><p className="mt-1 break-words font-display text-lg font-bold tabular">{v}</p></div>)}</div></div>
    {draft ? <form className="space-y-4" onSubmit={save}>
      <Button variant="ghost" type="button" onClick={() => { setDraft(null); setMessage(""); }}><ArrowLeft className="rtl:rotate-180" />{t("backToProducts")}</Button>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-2 text-sm font-medium">{t("productName")}<Input dir="auto" required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
        <label className="space-y-2 text-sm font-medium">{t("category")}<Select dir={dir} value={draft.category} onValueChange={(category: Category) => setDraft({ ...draft, category })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{categories.map((c) => <SelectItem value={c} key={c}>{tv(c)}</SelectItem>)}</SelectContent></Select></label>
        <label className="space-y-2 text-sm font-medium">{t("price")}<Input dir="auto" required type="number" min="0" step="0.01" value={draft.price} onChange={(e) => setDraft({ ...draft, price: Number(e.target.value) })} /></label>
        <label className="space-y-2 text-sm font-medium">{t("stock")}<Input dir="auto" required type="number" min="0" step="1" value={draft.stock} onChange={(e) => setDraft({ ...draft, stock: Number(e.target.value) })} /></label>
        <label className="space-y-2 text-sm font-medium">{t("barcode")}<Input value={draft.barcode} onChange={(e) => setDraft({ ...draft, barcode: e.target.value })} /></label>
        <label className="space-y-2 text-sm font-medium">{t("productSymbol")}<Input maxLength={12} value={draft.emoji} onChange={(e) => setDraft({ ...draft, emoji: e.target.value })} /></label>
      </div>
      <Button type="submit"><Save />{t("saveProduct")}</Button>
    </form> : <>
      <div className="flex flex-wrap items-center gap-3"><Input aria-label={t("searchInventory")} placeholder={t("searchInventory")} value={query} onChange={(e) => setQuery(e.target.value)} className="min-w-0 flex-1" /><Button onClick={() => { setDraft(blank()); setMessage(""); }}><Plus />{t("addProduct")}</Button></div>
      <div className="overflow-x-auto"><table className="w-full text-start text-sm"><thead className="border-b text-muted-foreground"><tr><th className="py-3 pe-3">{t("product")}</th><th className="p-3">{t("price")}</th><th className="p-3">{t("stock")}</th><th className="p-3">{t("actions")}</th></tr></thead><tbody className="divide-y">{products.filter((p) => `${p.name} ${p.barcode}`.toLowerCase().includes(query.toLowerCase())).map((p) => <tr key={p.id}><td className="py-3 pe-3"><p className="font-medium">{p.emoji} {p.name}</p><p className="text-xs text-muted-foreground">{tv(p.category)} · {p.barcode || t("noBarcode")}</p></td><td className="p-3 tabular">{peso(p.price)}</td><td className={`p-3 font-semibold tabular ${p.stock < 10 ? "text-destructive" : "text-success"}`}>{p.stock}</td><td className="p-3"><div className="flex gap-1"><Button variant="ghost" size="icon" aria-label={t("edit", { name: p.name })} title={t("editProduct")} onClick={() => { setDraft({ ...p }); setMessage(""); }}><Pencil /></Button><Button variant="ghost" size="icon" className="text-destructive" aria-label={t("removeName", { name: p.name })} title={t("removeProduct")} onClick={() => setDeleting(p.id)}><Trash2 /></Button></div>{deleting === p.id && <div className="mt-2 space-y-2"><p className="text-xs">{t("removeConfirm")}</p><Button variant="destructive" size="sm" onClick={() => { pos.deleteProduct(p.id); setDeleting(null); }}>{t("remove")}</Button><Button variant="ghost" size="sm" onClick={() => setDeleting(null)}>{t("keep")}</Button></div>}</td></tr>)}</tbody></table>{!products.length && <p className="py-8 text-center text-muted-foreground">{t("noProductsYet")}</p>}</div>
    </>}
    <div className="space-y-3 border-t pt-4">
      <p className="text-sm text-muted-foreground">{t("loadReminderHint")}</p>
      {confirmLoad ? <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-medium">{t("loadReminderConfirm")}</span>
        <Button size="sm" onClick={() => { pos.applyClientSeed(applyReminderClient(getPosState())); setConfirmLoad(false); setMessage(t("reminderMenuLoaded", { n: reminderMenu.length })); }}>{t("loadReminderMenu")}</Button>
        <Button size="sm" variant="ghost" onClick={() => setConfirmLoad(false)}>{t("cancel")}</Button></div>
      : <Button variant="outline" onClick={() => { setConfirmLoad(true); setMessage(""); }}><Boxes />{t("loadReminderMenu")}</Button>}
    </div>
    {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
  </div>;
}

/**
 * The one and only POS Settings form (discounts, app-logo toggle,
 * currency, VAT, payment options, special-request presets, local
 * connection). Shown in the merged "POS Settings / Reports" surface
 * outside Admin, behind the Admin PIN — not duplicated inside Admin.
 */
export function PosSettingsForm() {
  const { t, dir } = useT();
  const settings = usePos((s) => s.settings);
  const [draft, setDraft] = useState(settings);
  const [vatPct, setVatPct] = useState(() => String(vatPercent(getVatRate(settings))));
  const [requests, setRequests] = useState<SpecialRequestPreset[]>(() => getSpecialRequests(settings));
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  function submit(e: FormEvent) {
    e.preventDefault();
    const options = draft.paymentOptions.map((p) => p.trim());
    if (!options.length || options.some((p) => !p) || new Set(options.map((p) => p.toLowerCase())).size !== options.length) { setError(t("paymentError")); return; }
    const parsedVat = Number(vatPct);
    if (!vatPct.trim() || !Number.isFinite(parsedVat) || parsedVat < 0 || parsedVat > 100) { setError(t("vatError")); return; }
    const cleanReqs = requests.map((r) => ({ ...r, label: r.label.trim(), price: Number(r.price) }));
    if (cleanReqs.some((r) => !r.label || !Number.isFinite(r.price) || r.price < 0) || new Set(cleanReqs.map((r) => r.label.toLowerCase())).size !== cleanReqs.length) { setError(t("requestPresetError")); return; }
    const { stations: _stations, ...draftWithoutStations } = draft;
    pos.updateSettings({ ...draftWithoutStations, useStoreLogoAsAppLogo: getPosState().settings.useStoreLogoAsAppLogo === true, localPairingCode: getPosState().settings.localPairingCode, paymentOptions: options, vatRate: parsedVat / 100, specialRequests: cleanReqs });
    setSaved(true); setError("");
  }
  return <form className="max-w-lg space-y-6" onSubmit={submit}>
    <div className="flex items-center justify-between border-b pb-4"><label htmlFor="discount-enabled" className="text-sm font-medium">{t("itemDiscounts")}</label><Switch id="discount-enabled" checked={draft.itemDiscounts} onCheckedChange={(itemDiscounts) => { setDraft({ ...draft, itemDiscounts }); setSaved(false); }} /></div>
    <div className="flex items-center justify-between gap-4 border-b pb-4">
      <div>
        <label htmlFor="store-logo-as-app-logo" className="text-sm font-medium">{t("useStoreLogoAsAppLogo")}</label>
        <p className="mt-0.5 text-xs text-muted-foreground">{t("useStoreLogoAsAppLogoHint")}</p>
      </div>
      <Switch id="store-logo-as-app-logo" checked={draft.useStoreLogoAsAppLogo === true} onCheckedChange={(useStoreLogoAsAppLogo) => { setDraft({ ...draft, useStoreLogoAsAppLogo }); pos.setUseStoreLogoAsAppLogo(useStoreLogoAsAppLogo); }} />
    </div>
    <label className="block space-y-2 text-sm font-medium">{t("currency")}<Select dir={dir} value={draft.currency} onValueChange={(currency: Currency) => { setDraft({ ...draft, currency }); setSaved(false); }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="PHP">PHP / ₱</SelectItem><SelectItem value="USD">USD / $</SelectItem><SelectItem value="SAR">SAR / ﷼</SelectItem></SelectContent></Select></label>
    <div className="space-y-2 border-b pb-4">
      <label htmlFor="vat-rate" className="block text-sm font-medium">{t("vatRateSetting")}</label>
      <div className="flex flex-wrap items-center gap-2">
        <Input id="vat-rate" type="number" min="0" max="100" step="0.5" value={vatPct} onChange={(e) => { setVatPct(e.target.value); setSaved(false); }} className="w-28 tabular" />
        <Button type="button" variant={vatPct === "12" ? "default" : "outline"} size="sm" onClick={() => { setVatPct("12"); setSaved(false); }}>{t("vatPhPreset")}</Button>
        <Button type="button" variant={vatPct === "15" ? "default" : "outline"} size="sm" onClick={() => { setVatPct("15"); setSaved(false); }}>{t("vatSaPreset")}</Button>
      </div>
      <div className="flex items-center justify-between gap-4 pt-2">
        <div>
          <label htmlFor="vat-included" className="text-sm font-medium">{t("pricesIncludeVat")}</label>
          <p className="mt-0.5 text-xs text-muted-foreground">{t("pricesIncludeVatHint")}</p>
        </div>
        <Switch id="vat-included" checked={draft.vatIncluded === true} onCheckedChange={(vatIncluded) => { setDraft({ ...draft, vatIncluded }); setSaved(false); }} />
      </div>
    </div>
    <div className="space-y-3"><h3 className="text-sm font-semibold">{t("paymentOptions")}</h3>{draft.paymentOptions.map((option, i) => <div key={i} className="flex gap-2"><Input dir="auto" aria-label={t("paymentOption", { n: i + 1 })} value={option} maxLength={40} onChange={(e) => { setDraft({ ...draft, paymentOptions: draft.paymentOptions.map((p, j) => j === i ? e.target.value : p) }); setSaved(false); }} /><Button type="button" variant="ghost" size="icon" aria-label={t("removePaymentOption", { n: i + 1 })} title={t("removePaymentOption", { n: i + 1 })} onClick={() => { setDraft({ ...draft, paymentOptions: draft.paymentOptions.filter((_, j) => j !== i) }); setSaved(false); }}><Trash2 /></Button></div>)}<Button type="button" variant="outline" onClick={() => { setDraft({ ...draft, paymentOptions: [...draft.paymentOptions, ""] }); setSaved(false); }}><Plus />{t("addPaymentOption")}</Button></div>
    <div className="space-y-3 border-t pt-4">
      <h3 className="text-sm font-semibold">{t("specialRequestPresets")}</h3>
      {requests.map((req, i) => (
        <div key={req.id} className="flex gap-2">
          <Input dir="auto" aria-label={t("requestLabel")} placeholder={t("requestLabel")} value={req.label} maxLength={50} onChange={(e) => { setRequests(requests.map((r, j) => j === i ? { ...r, label: e.target.value } : r)); setSaved(false); }} className="min-w-0 flex-1" />
          <Input type="number" min="0" step="0.01" aria-label={t("requestPrice")} placeholder="0" value={req.price} onChange={(e) => { setRequests(requests.map((r, j) => j === i ? { ...r, price: Number(e.target.value) } : r)); setSaved(false); }} className="w-24 tabular" />
          <Button type="button" variant="ghost" size="icon" aria-label={t("removeRequestPreset", { n: i + 1 })} onClick={() => { setRequests(requests.filter((_, j) => j !== i)); setSaved(false); }}><Trash2 /></Button>
        </div>
      ))}
      <Button type="button" variant="outline" onClick={() => { setRequests([...requests, { id: crypto.randomUUID(), label: "", price: 0 }]); setSaved(false); }}><Plus />{t("addRequestPreset")}</Button>
    </div>
    <LocalConnectionCard />
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex items-center gap-3"><Button type="submit"><Save />{t("saveSettings")}</Button>{saved && <span role="status" className="text-sm text-success">{t("saved")}</span>}</div>
  </form>;
}

function StationManager() {
  const { t, tv } = useT();
  const settings = usePos((s) => s.settings);
  const products = usePos((s) => s.products);
  const stations = getStations(settings);
  // null = station list only; the form appears after Add Station / Edit.
  const [form, setForm] = useState<{ id: string | null; name: string; selectedIds: string[] } | null>(null);
  const [query, setQuery] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  function openAdd() {
    setForm({ id: null, name: "", selectedIds: [] });
    setQuery(""); setDeleting(null); setMessage("");
  }
  function openEdit(station: StationConfig) {
    // Toggles reflect the station's current effective products, so a
    // category-based default (Bar/Kitchen) shows its products On.
    setForm({ id: station.id, name: station.name, selectedIds: stationEffectiveProductIds(station, products) });
    setQuery(""); setDeleting(null); setMessage("");
  }
  function save(e: FormEvent) {
    e.preventDefault();
    if (!form || !form.name.trim()) return;
    const station = pos.saveStation(form.name, form.selectedIds, form.id ?? undefined);
    if (station) { setForm(null); setMessage(t("stationSaved")); }
  }

  if (!form) {
    return <div className="space-y-5">
      <p className="text-sm text-muted-foreground">{t("stationsHint")}</p>
      <Button type="button" onClick={openAdd}><Plus />{t("addStation")}</Button>
      {!stations.length && <p className="py-6 text-center text-sm text-muted-foreground">{t("noStations")}</p>}
      {stations.length > 0 && (
        <ul className="divide-y border-y">
          {stations.map((station) => {
            const onCount = stationEffectiveProductIds(station, products).length;
            return (
              <li key={station.id} className="flex flex-wrap items-center gap-3 py-3">
                <ChefHat className="size-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{station.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {onCount ? t("stationProductsOn", { n: onCount }) : t("stationNoCategories")}
                  </p>
                </div>
                {deleting === station.id ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm">{t("deleteStationConfirm")}</span>
                    <Button variant="destructive" size="sm" onClick={() => { pos.deleteStation(station.id); setDeleting(null); }}>{t("deleteStation")}</Button>
                    <Button variant="ghost" size="sm" onClick={() => setDeleting(null)}>{t("keep")}</Button>
                  </div>
                ) : (
                  <div className="flex gap-1">
                    <Button type="button" variant="outline" size="sm" onClick={() => openEdit(station)}>
                      <Pencil />{t("editStation")}
                    </Button>
                    <Button type="button" variant="ghost" size="icon" className="text-destructive"
                      aria-label={t("deleteStation")} title={t("deleteStation")}
                      onClick={() => setDeleting(station.id)}>
                      <Trash2 />
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {message && <p role="status" className="text-sm text-success">{message}</p>}
    </div>;
  }

  const visible = products.filter((p) => `${p.name} ${p.category}`.toLowerCase().includes(query.toLowerCase()));
  const visibleIds = visible.map((p) => p.id);
  const selected = new Set(form.selectedIds);
  const allVisibleOn = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));
  const someVisibleOn = visibleIds.some((id) => selected.has(id));

  return <form className="space-y-5" onSubmit={save}>
    <Button variant="ghost" type="button" onClick={() => setForm(null)}>
      <ArrowLeft className="rtl:rotate-180" />{t("backToStations")}
    </Button>
    <label className="block max-w-lg space-y-2 text-sm font-medium">{t("stationName")}
      <Input dir="auto" required autoFocus value={form.name} maxLength={60}
        placeholder={t("stationNamePlaceholder")}
        onChange={(e) => setForm({ ...form, name: e.target.value })} />
    </label>
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold">{t("stationProducts")}</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">{t("stationProductsHint")}</p>
      </div>
      <Input aria-label={t("searchProducts")} placeholder={t("searchProducts")} value={query}
        onChange={(e) => setQuery(e.target.value)} className="max-w-lg" />
      <label className="flex items-center gap-3 border-y py-3 text-sm font-medium">
        <Checkbox
          checked={allVisibleOn ? true : someVisibleOn ? "indeterminate" : false}
          disabled={!visibleIds.length}
          aria-label={t("All")}
          onCheckedChange={(checked) => setForm({
            ...form,
            selectedIds: toggleStationProductSelection(form.selectedIds, visibleIds, checked === true),
          })} />
        {t("All")}
        <span className="text-xs font-normal text-muted-foreground">
          {t("stationProductsOn", { n: form.selectedIds.length })}
        </span>
      </label>
      {CATEGORIES.map((category) => {
        const group = visible.filter((p) => p.category === category);
        if (!group.length) return null;
        return (
          <div key={category} className="space-y-1">
            <h4 className="pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tv(category)}</h4>
            <ul className="divide-y">
              {group.map((product) => {
                const on = selected.has(product.id);
                return (
                  <li key={product.id} className="flex items-center gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{product.emoji} {product.name}</p>
                      <p className="text-xs text-muted-foreground">{tv(product.category)}</p>
                    </div>
                    <Switch
                      checked={on}
                      aria-label={product.name}
                      onCheckedChange={(checked) => setForm({
                        ...form,
                        selectedIds: toggleStationProductSelection(form.selectedIds, [product.id], checked),
                      })} />
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      {!products.length && <p className="py-6 text-center text-sm text-muted-foreground">{t("noProductsYet")}</p>}
      {products.length > 0 && !visible.length && <p className="py-6 text-center text-sm text-muted-foreground">{t("noProducts")}</p>}
    </div>
    <div className="flex flex-wrap items-center gap-3 border-t pt-4">
      <Button type="submit" disabled={!form.name.trim()}><Save />{t("saveStation")}</Button>
      <Button type="button" variant="ghost" onClick={() => setForm(null)}>{t("cancel")}</Button>
    </div>
  </form>;
}

function PeopleManager({ kind }: { kind: "staff" | "customers" }) {
  const { t } = useT();
  const people = usePos((s) => s[kind]);
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [query, setQuery] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  return <div className="space-y-5">
    <form className="grid items-end gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; pos.addPerson(kind, name.trim(), contact.trim()); setName(""); setContact(""); }}>
      <label className="space-y-2 text-sm font-medium">{t(kind === "staff" ? "cashierName" : "customerName")}<Input dir="auto" required value={name} maxLength={100} onChange={(e) => setName(e.target.value)} /></label>
      <label className="space-y-2 text-sm font-medium">{t("contactEmail")}<Input dir="auto" value={contact} maxLength={200} onChange={(e) => setContact(e.target.value)} /></label>
      <Button type="submit" disabled={!name.trim()} className="justify-self-start"><Plus />{t(kind === "staff" ? "addStaff" : "addCustomer")}</Button>
    </form>
    <div className="border-t pt-4"><div className="mb-3 flex items-center justify-between gap-3"><h3 className="text-sm font-semibold">{t(kind === "staff" ? "cashiers" : "customers", { n: people.length })}</h3><Input className="max-w-xs" aria-label={t("search")} placeholder={t("search")} value={query} onChange={(e) => setQuery(e.target.value)} /></div>
      <ul className="divide-y">{people.filter((p) => `${p.name} ${p.contact}`.toLowerCase().includes(query.toLowerCase())).map((p) => <li key={p.id} className="flex flex-wrap items-center gap-3 py-3"><div className="min-w-0 flex-1"><p className="break-words font-medium">{p.name}</p><p className="break-words text-sm text-muted-foreground">{p.contact || "—"}</p></div>{deleting === p.id ? <div className="flex gap-1"><Button size="sm" variant="destructive" onClick={() => { pos.removePerson(kind, p.id); setDeleting(null); }}>{t("remove")}</Button><Button size="sm" variant="ghost" onClick={() => setDeleting(null)}>{t("keep")}</Button></div> : <Button variant="ghost" size="icon" className="text-destructive" aria-label={t("removeName", { name: p.name })} title={t(kind === "staff" ? "removeStaff" : "removeCustomer")} onClick={() => setDeleting(p.id)}><Trash2 /></Button>}</li>)}</ul>
      {!people.length && <div className="py-10 text-center text-sm text-muted-foreground">{t(kind === "staff" ? "noCashiers" : "noCustomers")}</div>}
    </div>
  </div>;
}

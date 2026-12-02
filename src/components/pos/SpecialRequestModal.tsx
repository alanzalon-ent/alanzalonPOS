import { useState } from "react";
import { Check } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { getSpecialRequests, peso, pos, usePos, type CartLine, type SpecialRequestPreset } from "@/lib/pos-store";
import { useT } from "@/lib/i18n";

export function SpecialRequestModal({ line, onClose }: { line: CartLine; onClose: () => void }) {
  const { t, dir } = useT();
  const settings = usePos((s) => s.settings);
  const presets = getSpecialRequests(settings);
  const [selected, setSelected] = useState<SpecialRequestPreset[]>(() => line.addons ?? []);
  const [note, setNote] = useState(() => line.note ?? "");

  const extraSaved = selected.filter((s) => !presets.some((p) => p.id === s.id));
  const chips = [...presets, ...extraSaved];
  const addonSum = selected.reduce((sum, a) => sum + a.price, 0);
  const unitPrice = line.product.price + addonSum;

  function toggleChip(preset: SpecialRequestPreset) {
    setSelected((prev) => prev.some((a) => a.id === preset.id) ? prev.filter((a) => a.id !== preset.id) : [...prev, preset]);
  }

  function save() {
    pos.setItemRequest(line.product.id, selected, note);
    onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent dir={dir} className="w-[calc(100%-1.5rem)] max-w-md rounded-2xl">
        <DialogTitle className="font-display text-lg">{t("specialRequestFor", { name: line.product.name })}</DialogTitle>
        <DialogDescription className="flex items-center justify-between text-sm">
          <span>{t("unitPrice")}</span>
          <span className="font-display font-bold text-foreground tabular">{peso(unitPrice)}</span>
        </DialogDescription>

        {chips.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("mostRequested")}</p>
            <div className="flex flex-wrap gap-2">
              {chips.map((preset) => {
                const active = selected.some((a) => a.id === preset.id);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleChip(preset)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition ${active ? "border-primary bg-accent text-accent-foreground" : "border-border bg-background text-foreground hover:bg-muted"}`}
                  >
                    {active && <Check className="size-3.5 text-primary" />}
                    <span dir="auto">{preset.label}</span>
                    <span className="text-xs font-semibold text-muted-foreground tabular">
                      {preset.price > 0 ? `+${peso(preset.price)}` : t("free")}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="custom-item-note" className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("customRequest")}
          </label>
          <textarea
            id="custom-item-note"
            dir="auto"
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("customRequestPlaceholder")}
            className="w-full resize-y rounded-xl border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"
          />
        </div>

        <div className="flex gap-2 pt-1">
          <Button type="button" variant="outline" onClick={() => { setSelected([]); setNote(""); }} disabled={!selected.length && !note.trim()}>
            {t("clearRequest")}
          </Button>
          <Button type="button" className="flex-1" onClick={save}>
            {t("saveRequest")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
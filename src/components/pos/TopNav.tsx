import { useNavigate } from "@tanstack/react-router";
import { MonitorSmartphone, Boxes, LockKeyhole, Settings, Languages, Wallet, LogOut, History, MoreVertical } from "lucide-react";
import { useT } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AdminPanel } from "./AdminPanel";
import { ReportsPanel } from "./ReportsPanel";
import { ShiftModal } from "./ShiftModal";
import { HistoryPanel } from "./HistoryPanel";
import { pos, usePos } from "@/lib/pos-store";
import { useCloudPos } from "./CloudPosProvider";

// Cashier Display is the main device. No display tabs in the header:
// switching displays goes through ⋯ → Station (role-gated picker),
// and Inventory lives in the ⋯ menu too, so the main screen stays clean.
export function TopNav() {
  const navigate = useNavigate();
  const { user, signOut } = useCloudPos();
  const [panel, setPanel] = useState<"admin" | "reports" | "shift" | "history" | null>(null);
  const store = usePos((s) => s.store);
  const activeShift = usePos((s) => s.activeShift);
  const storageError = usePos((s) => s.storageError);
  const [logoFailed, setLogoFailed] = useState(false);
  const { t, lang, dir } = useT();
  useEffect(() => { document.documentElement.lang = lang; document.documentElement.dir = dir; }, [lang, dir]);
  useEffect(() => { pos.hydrate(); }, []);
  useEffect(() => { setLogoFailed(false); }, [store.logo]);
  const connected = usePos((s) => s.connected);
  return (
    <header className="sticky top-0 z-30 bg-shell text-shell-foreground">
      <div className="flex flex-wrap items-center gap-3 px-4 py-2.5 md:px-5 md:py-3">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {store.logo && !logoFailed ? <img src={store.logo} alt={`${store.name} logo`} className="size-10 shrink-0 rounded-lg bg-card object-contain md:size-12" onError={() => setLogoFailed(true)} /> : <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary md:size-12 font-display text-sm font-bold text-primary-foreground">{store.name.charAt(0).toUpperCase()}</div>}
          <div className="min-w-0 leading-tight">
            <div className="truncate font-display text-sm font-semibold sm:text-base md:text-lg">{store.name}</div>
            <div className="mt-1 text-[10px] text-shell-muted">{t("by")} <bdi className="font-semibold text-shell-foreground">Alanzalon Enterprise</bdi></div>
            <Button variant="ghost" size="sm" onClick={() => pos.setConnected(!connected)} className="mt-0.5 h-auto justify-start gap-1.5 p-0 text-xs text-shell-muted hover:bg-transparent hover:text-shell-foreground" title={t("toggleConnection")}>
              <span className={`size-2 rounded-full ${connected ? "bg-success animate-pulse" : "bg-destructive"}`} />
              {connected ? t("connected") : t("offline")}
            </Button>
          </div>
        </div>
        {/* Action row (Shift / language / Admin / Reports / History / Switch
            device / Log out) is hidden behind this discreet ⋯ menu so the
            main screen stays clean; everything is one tap away. */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="relative shrink-0 text-shell-muted hover:bg-shell-2 hover:text-shell-foreground" aria-label={t("moreActions")} title={t("moreActions")}>
              <MoreVertical />
              {activeShift && <span className="absolute end-1 top-1 size-2 rounded-full bg-success" />}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuItem onSelect={() => setPanel("shift")}>
              <Wallet />{activeShift ? t("shiftOpen") : t("openShift")}
              {activeShift && <span className="ms-auto size-2 rounded-full bg-success" />}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => pos.setLanguage(lang === "ar" ? "en" : "ar")} lang={lang === "ar" ? "en" : "ar"}>
              <Languages />{t("language")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setPanel("admin")}><LockKeyhole />{t("admin")}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setPanel("reports")}><Settings />{t("settingsReports")}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setPanel("history")}><History />{t("history")}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate({ to: "/inventory" })}><Boxes />{t("inventory")}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate({ to: "/device" })}><MonitorSmartphone />{t("switchDevice")}</DropdownMenuItem>
            {user && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={async () => { await signOut(); navigate({ to: "/login" }); }} title={user.email ?? undefined}>
                  <LogOut />{t("logOut")}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {storageError && <p role="alert" className="bg-destructive px-4 py-2 text-xs text-destructive-foreground">{t("storageError")}</p>}
      {panel === "admin" && <AdminPanel onClose={() => setPanel(null)} />}
      {panel === "reports" && <ReportsPanel onClose={() => setPanel(null)} />}
      {panel === "shift" && <ShiftModal onClose={() => setPanel(null)} />}
      {panel === "history" && <HistoryPanel onClose={() => setPanel(null)} />}
    </header>
  );
}

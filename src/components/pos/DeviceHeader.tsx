import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { LayoutGrid, LogOut, MonitorSmartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCloudPos } from "./CloudPosProvider";
import { readSavedDevice } from "@/lib/device";
import { useT, type TKey } from "@/lib/i18n";
import { usePos } from "@/lib/pos-store";

/**
 * Minimal header for Bar / Kitchen / Customer displays: store name and
 * device label only — no prices, admin, reports, settings or inventory.
 * Switch device and Log out stay reachable for staff.
 */
export function DeviceHeader({ labelKey, actions }: { labelKey: TKey; actions?: ReactNode }) {
  const navigate = useNavigate();
  const { t } = useT();
  const store = usePos((s) => s.store);
  const { user, business, signOut } = useCloudPos();
  const device = user && business ? readSavedDevice(user.id, business.id) : null;
  const [logoFailed, setLogoFailed] = useState(false);
  useEffect(() => { setLogoFailed(false); }, [store.logo]);

  return (
    <header className="sticky top-0 z-30 bg-shell text-shell-foreground">
      <div className="flex flex-wrap items-center gap-3 px-4 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {store.logo && !logoFailed
            ? <img src={store.logo} alt={`${store.name} logo`} className="size-10 shrink-0 rounded-lg bg-card object-contain" onError={() => setLogoFailed(true)} />
            : <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary font-display text-sm font-bold text-primary-foreground">
                {(store.name || "A").charAt(0).toUpperCase()}
              </div>}
          <div className="min-w-0 leading-tight">
            <div className="truncate font-display text-sm font-semibold sm:text-base">{store.name}</div>
            <div className="text-[10px] text-shell-muted">{t(labelKey)}</div>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          {actions}
          {device === "cashier" && (
            <Button variant="secondary" asChild className="gap-1.5 px-2.5 sm:px-3">
              <Link to="/"><LayoutGrid /><span className="hidden sm:inline">{t("backToCashier")}</span></Link>
            </Button>
          )}
          <Button variant="secondary" onClick={() => navigate({ to: "/device" })} className="gap-1.5 px-2.5 sm:px-3">
            <MonitorSmartphone /><span className="hidden sm:inline">{t("switchDevice")}</span>
          </Button>
          <Button
            variant="secondary"
            onClick={async () => { await signOut(); navigate({ to: "/login" }); }}
            className="gap-1.5 px-2.5 sm:px-3"
            aria-label={t("logOut")}
            title={user?.email ?? undefined}
          >
            <LogOut /><span className="hidden sm:inline">{t("logOut")}</span>
          </Button>
        </div>
      </div>
    </header>
  );
}

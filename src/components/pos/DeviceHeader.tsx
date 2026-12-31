import { useState, useSyncExternalStore } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { LayoutGrid, LockKeyhole, LogOut, MonitorSmartphone, MoreVertical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useCloudPos } from "./CloudPosProvider";
import { AppLogo } from "./AppLogo";
import {
  customerDisplayScopeForStation,
  customerDisplayScopeForUser,
  readCustomerDisplay,
  readSavedDevice,
  resolveLoggedInDevice,
  saveCustomerDisplay,
  subscribeCustomerDisplay,
} from "@/lib/device";
import { useT, type TKey } from "@/lib/i18n";
import { getStations, restoreLocalPos, usePos, validAdminPin } from "@/lib/pos-store";
import { clearStationSession, useStationSession } from "@/lib/station-session";
import { saveLocalCodeOverride, saveLocalEndpoint } from "@/lib/local-transport";

/**
 * Minimal header for station / Customer displays: store name and
 * device label only — no prices, admin, reports, settings or inventory.
 * Device and Log out are hidden behind the discreet ⋯ menu
 * (same style as the Cashier header), and tapping ⋯ asks for the
 * Admin PIN first so staff/customers cannot easily leave the display.
 * The menu re-locks every time it closes.
 */
export function DeviceHeader({ labelKey, label }: { labelKey?: TKey; label?: string }) {
  const navigate = useNavigate();
  const { t, dir } = useT();
  const store = usePos((s) => s.store);
  const settings = usePos((s) => s.settings);
  const { user, business, signOut } = useCloudPos();
  const stationSession = useStationSession();
  const isStationOnly = !user && Boolean(stationSession);
  const device = user && business
    ? resolveLoggedInDevice(business.role, readSavedDevice(user.id, business.id), getStations(settings))
    : null;
  const customerDisplayOn = useSyncExternalStore(
    subscribeCustomerDisplay,
    () => {
      if (user && business) {
        return readCustomerDisplay(customerDisplayScopeForUser(user.id, business.id));
      }
      if (stationSession) {
        return readCustomerDisplay(customerDisplayScopeForStation(stationSession.businessId));
      }
      return false;
    },
    () => false,
  );
  const [pinOpen, setPinOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");

  const closePin = () => { setPinOpen(false); setPin(""); setError(""); };

  return (
    <header className="sticky top-0 z-30 bg-shell text-shell-foreground">
      <div className="flex flex-wrap items-center gap-3 px-4 py-2.5 md:px-5 md:py-3">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <AppLogo />
          <div className="min-w-0 leading-tight">
            <div className="truncate font-display text-sm font-semibold sm:text-base md:text-lg">{store.name}</div>
            <div className="text-[10px] text-shell-muted">{label ?? (labelKey ? t(labelKey) : "")}</div>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {device === "cashier" && !customerDisplayOn && (
            <Button variant="secondary" asChild className="gap-1.5 px-2.5 sm:px-3">
              <Link to="/"><LayoutGrid /><span className="hidden sm:inline">{t("backToCashier")}</span></Link>
            </Button>
          )}
          {/* ⋯ menu, same style as Cashier. Opening it first asks for the
              Admin PIN; the menu itself only opens after a correct PIN,
              and closing it re-locks (next tap asks for the PIN again). */}
          <DropdownMenu
            dir={dir}
            open={menuOpen}
            onOpenChange={(open) => {
              if (open) setPinOpen(true);
              else setMenuOpen(false);
            }}
          >
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="relative shrink-0 text-shell-muted hover:bg-shell-2 hover:text-shell-foreground" aria-label={t("moreActions")} title={t("moreActions")}>
                <MoreVertical />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuItem onSelect={() => navigate({ to: "/device" })}>
                <MonitorSmartphone />{t("devicePage")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {isStationOnly && stationSession ? (
                <DropdownMenuItem
                  onSelect={() => {
                    saveCustomerDisplay(
                      customerDisplayScopeForStation(stationSession.businessId),
                      false,
                    );
                    clearStationSession();
                    saveLocalEndpoint(stationSession.businessId, null);
                    saveLocalCodeOverride(stationSession.businessId, null);
                    restoreLocalPos();
                    navigate({ to: "/login", replace: true });
                  }}
                >
                  <LogOut />{t("stationDisconnect")}
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  onSelect={async () => { await signOut(); navigate({ to: "/login" }); }}
                  title={user?.email ?? undefined}
                >
                  <LogOut />{t("logOut")}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <Dialog open={pinOpen} onOpenChange={(open) => { if (!open) closePin(); }}>
        <DialogContent dir={dir} className="w-[calc(100%-1.5rem)] max-w-sm rounded-lg">
          <div className="mx-auto grid size-14 place-items-center rounded-lg bg-accent text-accent-foreground"><LockKeyhole className="size-7" /></div>
          <DialogTitle className="text-center font-display">{t("adminAccess")}</DialogTitle>
          <DialogDescription className="text-center">{store.name}</DialogDescription>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (validAdminPin(pin)) { closePin(); setMenuOpen(true); }
              else { setError(t("wrongPin")); setPin(""); }
            }}
          >
            <label className="block text-sm font-medium" htmlFor="station-admin-pin">{t("pin")}</label>
            <Input
              id="station-admin-pin"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              value={pin}
              onChange={(e) => { setPin(e.target.value.replace(/\D/g, "")); setError(""); }}
              className="h-14 text-center text-2xl"
              autoFocus
            />
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button className="w-full" type="submit" disabled={pin.length !== 4}><LockKeyhole />{t("unlock")}</Button>
            <Button className="w-full" type="button" variant="ghost" onClick={closePin}>{t("cancel")}</Button>
          </form>
        </DialogContent>
      </Dialog>
    </header>
  );
}

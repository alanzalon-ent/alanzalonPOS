import { useEffect, useMemo, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useCloudPos } from "./CloudPosProvider";
import { LoadingLogo } from "./BootSplash";
import { LocalTransportProvider } from "./LocalTransportProvider";
import { LocalConnectionCard } from "./LocalConnection";
import { localDataSummary } from "@/lib/cloud-pos-data";
import {
  clearSavedDevice,
  customerDisplayScopeForStation,
  customerDisplayScopeForUser,
  deviceAllowsPath,
  devicePath,
  deviceStationId,
  readCustomerDisplay,
  readSavedDevice,
  resolveLoggedInDevice,
  saveCustomerDisplay,
  subscribeCustomerDisplay,
  subscribeDeviceChoice,
} from "@/lib/device";
import { useT } from "@/lib/i18n";
import {
  getStations,
  readLocalPosSnapshot,
  readStoredPosSnapshot,
  replacePosState,
  restoreLocalPos,
  usePos,
} from "@/lib/pos-store";
import {
  clearStationSession,
  stationStorageKey,
  useStationSession,
  type StationSession,
} from "@/lib/station-session";
import { saveLocalCodeOverride, saveLocalEndpoint, useLocalStatus } from "@/lib/local-transport";

function Centered({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-8">
      <div className="w-full max-w-2xl md:max-w-3xl">{children}</div>
    </div>
  );
}

function Loading({ message }: { message: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-4">
      <LoadingLogo />
      <p className="text-sm text-muted-foreground">{message}</p>
    </div>
  );
}

/** First-run setup: the signed-in account has no business yet. */
function BusinessSetup() {
  const { createBusiness, notice, refreshBusinesses, signOut, user } = useCloudPos();
  const local = useMemo(() => readLocalPosSnapshot(), []);
  const summary = useMemo(() => localDataSummary(local), [local]);
  const hasLocal = summary.products > 0 || summary.orders > 0;
  const [name, setName] = useState(() =>
    local?.store?.name && local.store.name !== "Your Store" ? local.store.name : "",
  );
  const [importLocal, setImportLocal] = useState(hasLocal);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await createBusiness(name, importLocal && hasLocal);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the business.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Centered>
      <div className="rounded-3xl bg-card p-6 shadow-card sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-xl bg-primary font-display text-lg font-bold text-primary-foreground">A</div>
          <div>
            <h1 className="font-display text-xl font-bold">Set up your business</h1>
            <p className="text-sm text-muted-foreground">
              Signed in as {user?.email}. Create your shop once — every display device will connect to it.
            </p>
          </div>
        </div>

        {notice.status === "error" && (
          <div role="alert" className="mb-4 rounded-xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {notice.message}{" "}
            <button type="button" className="font-semibold underline" onClick={() => void refreshBusinesses().catch(() => {})}>
              Retry
            </button>
          </div>
        )}

        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="business-name">Business / shop name</Label>
            <Input
              id="business-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Reminder Coffee Shop"
              required
            />
          </div>
          {hasLocal && (
            <label className="flex items-start gap-3 rounded-xl bg-muted px-4 py-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-4"
                checked={importLocal}
                onChange={(e) => setImportLocal(e.target.checked)}
              />
              <span>
                Import this browser's current POS data
                <span className="block text-muted-foreground">
                  {summary.products} products, {summary.orders} orders, {summary.shifts} shifts found on this device.
                  Leave unchecked to start with an empty catalog.
                </span>
              </span>
            </label>
          )}
          {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy || !name.trim()}>
              {busy ? "Creating…" : "Create business"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => void signOut()}>
              <LogOut /> Log out
            </Button>
          </div>
        </form>
      </div>
    </Centered>
  );
}

/** Customer display On/Off toggle shown on both Device pages. */
function CustomerDisplayToggle({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  const { t } = useT();
  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl border p-4">
      <div className="min-w-0">
        <Label htmlFor="customer-display-toggle" className="text-sm font-semibold">
          {t("customerDisplay")}
        </Label>
        <p className="mt-1 text-xs text-muted-foreground">{t("customerDisplayToggleHint")}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="text-sm font-medium">{checked ? t("on") : t("off")}</span>
        <Switch
          id="customer-display-toggle"
          checked={checked}
          onCheckedChange={onChange}
          aria-label={t("customerDisplay")}
        />
      </div>
    </div>
  );
}

/**
 * Device page for a logged-in device (⋯ menu -> Device): the Customer
 * display toggle plus the local-server connection — server IP +
 * pairing code on the Cashier, connect / disconnect on a legacy
 * station/customer screen. There is no display picker: logging in
 * lands on the Cashier, and stations join through "Connect as
 * Station" on the Log In page.
 */
export function DevicePage() {
  const navigate = useNavigate();
  const { t } = useT();
  const { user, business, businesses, connect, connecting, signOut } = useCloudPos();
  const settings = usePos((s) => s.settings);
  const [error, setError] = useState<string | null>(null);
  const customerDisplayOn = useSyncExternalStore(
    subscribeCustomerDisplay,
    () => (user && business
      ? readCustomerDisplay(customerDisplayScopeForUser(user.id, business.id))
      : false),
    () => false,
  );

  if (!user || !business) return <Loading message="Loading…" />;
  const stations = getStations(settings);
  const baseDevice = resolveLoggedInDevice(
    business.role,
    readSavedDevice(user.id, business.id),
    stations,
  );
  const customerChecked = customerDisplayOn || baseDevice === "customer";
  const current = customerChecked ? "customer" : baseDevice;

  function onCustomerDisplayToggle(on: boolean) {
    if (!user || !business) return;
    saveCustomerDisplay(customerDisplayScopeForUser(user.id, business.id), on);
    if (on) {
      navigate({ to: "/display" });
      return;
    }
    // Off returns to the base role. A legacy picker-saved Customer
    // display has no base role underneath, so forget it and land on
    // the Cashier (or the role's first allowed display).
    if (baseDevice === "customer") clearSavedDevice(user.id, business.id);
    const target = baseDevice === "customer"
      ? resolveLoggedInDevice(business.role, null, stations)
      : baseDevice;
    navigate({ to: devicePath(target) });
  }

  return (
    <Centered>
      <div className="rounded-3xl bg-card p-6 shadow-card sm:p-8">
        <h1 className="font-display text-2xl font-bold">{t("devicePage")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {business.name} · {business.role} · {user.email}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">{t("devicePageHint")}</p>
        <div className="mt-4">
          <Button variant="secondary" onClick={() => navigate({ to: devicePath(current) })}>
            {t("backToDisplay")}
          </Button>
        </div>

        {businesses.length > 1 && (
          <div className="mt-6 space-y-1.5">
            <Label htmlFor="business-switch">Business</Label>
            <select
              id="business-switch"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              value={business.id}
              disabled={connecting}
              onChange={async (e) => {
                setError(null);
                try { await connect(e.target.value); }
                catch (err) { setError(err instanceof Error ? err.message : "Could not switch business."); }
              }}
            >
              {businesses.map((b) => (
                <option key={b.id} value={b.id}>{b.name} ({b.role})</option>
              ))}
            </select>
          </div>
        )}

        <div className="mt-6">
          <CustomerDisplayToggle checked={customerChecked} onChange={onCustomerDisplayToggle} />
        </div>

        <div className="mt-6">
          <LocalConnectionCard />
        </div>

        {error && <p role="alert" className="mt-4 text-sm font-medium text-destructive">{error}</p>}
        <div className="mt-6">
          <Button variant="ghost" onClick={async () => { await signOut(); navigate({ to: "/login" }); }}>
            <LogOut /> {t("logOut")}
          </Button>
        </div>
      </div>
    </Centered>
  );
}


/**
 * Device page for a no-login station device (added via "Connect as
 * Station" on the Log In page): the Customer display toggle,
 * connection status, and disconnect back to the Log In page. Reached
 * via ⋯ -> Device, behind the Admin PIN in the station header.
 */
export function StationDevicePage({ session }: { session: StationSession }) {
  const navigate = useNavigate();
  const { t } = useT();
  const settings = usePos((s) => s.settings);
  const store = usePos((s) => s.store);
  const status = useLocalStatus();
  const customerDisplayOn = useSyncExternalStore(
    subscribeCustomerDisplay,
    () => readCustomerDisplay(customerDisplayScopeForStation(session.businessId)),
    () => false,
  );
  const stationId = deviceStationId(session.device);
  const station = stationId
    ? getStations(settings).find((s) => s.id === stationId)
    : undefined;
  const customerChecked = customerDisplayOn || session.device === "customer";
  const displayLabel = customerChecked
    ? t("customerDisplay")
    : station
      ? t("stationDisplay", { name: station.name })
      : t("customerDisplay");

  function disconnect() {
    saveCustomerDisplay(customerDisplayScopeForStation(session.businessId), false);
    clearStationSession();
    saveLocalEndpoint(session.businessId, null);
    saveLocalCodeOverride(session.businessId, null);
    restoreLocalPos();
    navigate({ to: "/login", replace: true });
  }

  function onCustomerDisplayToggle(on: boolean) {
    saveCustomerDisplay(customerDisplayScopeForStation(session.businessId), on);
    if (on) {
      navigate({ to: "/display" });
    } else if (session.device !== "customer") {
      // Back to the station this device connected as.
      navigate({ to: devicePath(session.device) });
    } else {
      // Connected directly as Customer display: no station underneath,
      // so Off disconnects back to the Log In page to connect again.
      disconnect();
    }
  }

  return (
    <Centered>
      <div className="rounded-3xl bg-card p-6 shadow-card sm:p-8">
        <h1 className="font-display text-2xl font-bold">{t("devicePage")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {store.name || session.storeName} · {displayLabel}
        </p>
        <p className="mt-2 flex items-center gap-2 text-sm font-medium" role="status">
          <span className={`size-2 rounded-full ${status.mode === "local" ? "bg-success animate-pulse" : "bg-warning"}`} />
          {status.mode === "local"
            ? t("stationConnectedTo", { ip: session.host })
            : status.message ?? t("stationUnreachable")}
        </p>
        <div className="mt-4">
          <Button
            variant="secondary"
            onClick={() => navigate({ to: customerChecked ? "/display" : devicePath(session.device) })}
          >
            {t("backToDisplay")}
          </Button>
        </div>
        <div className="mt-6">
          <CustomerDisplayToggle checked={customerChecked} onChange={onCustomerDisplayToggle} />
        </div>
        <div className="mt-6 flex flex-wrap gap-2">
          <Button variant="ghost" onClick={disconnect}>
            <LogOut /> {t("stationDisconnect")}
          </Button>
        </div>
      </div>
    </Centered>
  );
}

/**
 * Gate for a no-login station device: locked to its station/Customer
 * display plus the Device page, fed only by the Cashier local server.
 */
function StationGate({ session, pathname, children }: {
  session: StationSession;
  pathname: string;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  // Restore this station's last snapshot (its own storage key) so a
  // restart shows the shop right away, then the local poll refreshes it.
  useMemo(() => {
    const saved = readStoredPosSnapshot(stationStorageKey(session.businessId));
    replacePosState(saved ?? {}, stationStorageKey(session.businessId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.businessId]);

  const customerDisplayOn = useSyncExternalStore(
    subscribeCustomerDisplay,
    () => readCustomerDisplay(customerDisplayScopeForStation(session.businessId)),
    () => false,
  );
  const device = customerDisplayOn || session.device === "customer"
    ? "customer"
    : session.device;
  const allowed = pathname === "/device" || deviceAllowsPath(device, pathname);
  useEffect(() => {
    if (!allowed) navigate({ to: devicePath(device), replace: true });
  }, [allowed, navigate, device]);

  if (!allowed) return <Loading message="Loading…" />;
  return (
    <LocalTransportProvider businessId={session.businessId} role="barista" device={device}>
      {pathname === "/device" ? <StationDevicePage session={session} /> : children}
    </LocalTransportProvider>
  );
}

function SyncBanner() {
  const { notice, retrySync } = useCloudPos();
  if (notice.status !== "error" && notice.status !== "offline") return null;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 bg-warning px-4 py-2 text-sm text-foreground">
      <span className="min-w-0 flex-1">
        {notice.message || "Cloud sync problem."}
        {notice.pending > 0 ? ` (${notice.pending} change${notice.pending === 1 ? "" : "s"} queued on this device)` : ""}
      </span>
      <Button size="sm" variant="secondary" onClick={() => void retrySync().catch(() => {})}>
        Retry sync
      </Button>
    </div>
  );
}

/**
 * Gate between login and the POS screens:
 * login -> business setup (first time) -> Cashier. There is no device
 * picker: a fresh log in clears any legacy picker choice and lands on
 * the Cashier (the local server), while stations join through
 * "Connect as Station" on the Log In page. A picker choice saved
 * before this change is honored until log out so a station/customer
 * screen does not suddenly become the Cashier mid-session.
 */
export function DeviceGate({ pathname, children }: { pathname: string; children: ReactNode }) {
  const navigate = useNavigate();
  const { authReady, user, business, businesses, connecting, connect, notice } = useCloudPos();
  const stationSession = useStationSession();
  const savedDevice = useSyncExternalStore(
    subscribeDeviceChoice,
    () => (user && business ? readSavedDevice(user.id, business.id) : null),
    () => null,
  );

  const customerDisplayOn = useSyncExternalStore(
    subscribeCustomerDisplay,
    () => (user && business
      ? readCustomerDisplay(customerDisplayScopeForUser(user.id, business.id))
      : false),
    () => false,
  );
  const settings = usePos((s) => s.settings);
  const baseDevice = business
    ? resolveLoggedInDevice(business.role, savedDevice, getStations(settings))
    : null;
  // Customer display toggle overrides what this screen shows. The
  // transport keeps the base role when it is the Cashier, so the local
  // server keeps running and the display shows this Cashier's cart.
  const device = customerDisplayOn || baseDevice === "customer" ? "customer" : baseDevice;
  const transportDevice = baseDevice === "cashier" ? "cashier" : device;
  const blocked = Boolean(
    device && pathname !== "/device" && !deviceAllowsPath(device, pathname),
  );

  useEffect(() => {
    if (blocked && device) navigate({ to: devicePath(device), replace: true });
  }, [blocked, device, navigate]);

  if (pathname === "/login") return <>{children}</>;
  // No account login, but this device was added as a station: it runs
  // purely off the Cashier local server. A real login always wins.
  if (authReady && !user && stationSession) {
    return (
      <StationGate session={stationSession} pathname={pathname}>
        {children}
      </StationGate>
    );
  }
  if (!authReady || !user) return <Loading message="Loading…" />;
  if (connecting && !business) return <Loading message="Connecting to your business…" />;

  if (!business) {
    if (businesses.length > 0) {
      // Businesses exist but connecting failed; let the user retry one.
      return (
        <Centered>
          <div className="rounded-3xl bg-card p-6 shadow-card sm:p-8">
            <h1 className="font-display text-xl font-bold">Open your business</h1>
            {notice.message && <p role="alert" className="mt-2 text-sm text-destructive">{notice.message}</p>}
            <div className="mt-4 grid gap-2">
              {businesses.map((b) => (
                <Button key={b.id} variant="secondary" disabled={connecting} onClick={() => void connect(b.id).catch(() => {})}>
                  {b.name} ({b.role})
                </Button>
              ))}
            </div>
          </div>
        </Centered>
      );
    }
    return <BusinessSetup />;
  }

  if (pathname === "/device") {
    return (
      <LocalTransportProvider businessId={business.id} role={business.role} device={transportDevice}>
        {children}
      </LocalTransportProvider>
    );
  }
  if (blocked) return <Loading message="Loading…" />;

  return (
    <LocalTransportProvider businessId={business.id} role={business.role} device={transportDevice}>
      <SyncBanner />
      {children}
    </LocalTransportProvider>
  );
}

import { useEffect, useMemo, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ChefHat, LayoutGrid, LogOut, MonitorSmartphone, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCloudPos } from "./CloudPosProvider";
import { LoadingLogo } from "./BootSplash";
import { LocalTransportProvider } from "./LocalTransportProvider";
import { LocalConnectionCard } from "./LocalConnection";
import { localDataSummary } from "@/lib/cloud-pos-data";
import {
  allowedDevices,
  deviceAllowsPath,
  devicePath,
  deviceRedirectPath,
  deviceStationId,
  readSavedDevice,
  saveDevice,
  subscribeDeviceChoice,
  type DeviceKind,
} from "@/lib/device";
import { useT, type TKey } from "@/lib/i18n";
import {
  getStations,
  readLocalPosSnapshot,
  readStoredPosSnapshot,
  replacePosState,
  restoreLocalPos,
  stationEffectiveProductIds,
  usePos,
} from "@/lib/pos-store";
import { stationDevice } from "@/lib/device";
import {
  clearStationSession,
  saveStationSession,
  stationStorageKey,
  useStationSession,
  type StationSession,
} from "@/lib/station-session";
import { saveLocalCodeOverride, saveLocalEndpoint, useLocalStatus } from "@/lib/local-transport";

const fixedDeviceMeta: Record<"cashier" | "customer", { label: TKey; desc: TKey; icon: LucideIcon }> = {
  cashier: { label: "cashierDisplay", desc: "mainDevice", icon: LayoutGrid },
  customer: { label: "customerDisplay", desc: "customerDeviceDesc", icon: MonitorSmartphone },
};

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

/**
 * Device page (⋯ menu -> Device; also shown after login): local-server
 * connection first (server IP + pairing code on the Cashier, connect /
 * disconnect on station devices), then pick/switch this screen's role.
 * The Local server pill no longer lives in the headers.
 */
export function DevicePicker() {
  const navigate = useNavigate();
  const { t } = useT();
  const { user, business, businesses, connect, connecting, signOut } = useCloudPos();
  const settings = usePos((s) => s.settings);
  const products = usePos((s) => s.products);
  const stations = getStations(settings);
  const [error, setError] = useState<string | null>(null);

  if (!user || !business) return <Loading message="Loading…" />;
  const allowed = allowedDevices(business.role, stations);
  const current = readSavedDevice(user.id, business.id);

  function choose(device: DeviceKind) {
    if (!user || !business) return;
    saveDevice(user.id, business.id, device);
    navigate({ to: devicePath(device) });
  }

  return (
    <Centered>
      <div className="rounded-3xl bg-card p-6 shadow-card sm:p-8">
        <h1 className="font-display text-2xl font-bold">{t("devicePage")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {business.name} · {business.role} · {user.email}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">{t("devicePageHint")}</p>
        {current && allowed.includes(current) && (
          <div className="mt-4">
            <Button variant="secondary" onClick={() => navigate({ to: devicePath(current) })}>
              {t("backToDisplay")}
            </Button>
          </div>
        )}
        <div className="mt-6">
          <LocalConnectionCard />
        </div>
        <h2 className="mt-8 font-display text-lg font-bold">{t("chooseDevice")}</h2>

        {businesses.length > 1 && (
          <div className="mt-4 space-y-1.5">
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

        <div className="mt-6 grid gap-3 sm:grid-cols-2 md:gap-4">
          {allowed.map((device) => {
            const stationId = deviceStationId(device);
            const station = stationId ? stations.find((s) => s.id === stationId) : undefined;
            const meta = stationId ? null : fixedDeviceMeta[device as "cashier" | "customer"];
            const Icon = meta?.icon ?? ChefHat;
            const label = station ? t("stationDisplay", { name: station.name }) : meta ? t(meta.label) : device;
            const onCount = station ? stationEffectiveProductIds(station, products).length : 0;
            const desc = station
              ? onCount
                ? t("stationProductsOn", { n: onCount })
                : t("stationNoCategories")
              : meta ? t(meta.desc) : "";
            return (
              <button
                key={device}
                type="button"
                onClick={() => choose(device)}
                className={`min-h-28 rounded-2xl border p-5 text-start md:p-6 transition hover:border-primary hover:bg-accent ${
                  current === device ? "border-primary bg-accent" : ""
                }`}
              >
                <Icon className="size-8 text-primary" />
                <span className="mt-3 block font-display text-lg font-bold">{label}</span>
                <span className="mt-1 block text-sm text-muted-foreground">{desc}</span>
              </button>
            );
          })}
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
 * Station" on the Log In page): connection status, switch display,
 * and disconnect back to the Log In page. Reached via ⋯ -> Device,
 * behind the Admin PIN in the station header.
 */
export function StationDevicePage({ session }: { session: StationSession }) {
  const navigate = useNavigate();
  const { t } = useT();
  const settings = usePos((s) => s.settings);
  const products = usePos((s) => s.products);
  const store = usePos((s) => s.store);
  const status = useLocalStatus();
  const stations = getStations(settings);

  function choose(device: DeviceKind) {
    saveStationSession({ ...session, device });
    navigate({ to: devicePath(device) });
  }

  function disconnect() {
    clearStationSession();
    saveLocalEndpoint(session.businessId, null);
    saveLocalCodeOverride(session.businessId, null);
    restoreLocalPos();
    navigate({ to: "/login", replace: true });
  }

  return (
    <Centered>
      <div className="rounded-3xl bg-card p-6 shadow-card sm:p-8">
        <h1 className="font-display text-2xl font-bold">{t("devicePage")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {store.name || session.storeName}
        </p>
        <p className="mt-2 flex items-center gap-2 text-sm font-medium" role="status">
          <span className={`size-2 rounded-full ${status.mode === "local" ? "bg-success animate-pulse" : "bg-warning"}`} />
          {status.mode === "local"
            ? t("stationConnectedTo", { ip: session.host })
            : status.message ?? t("stationUnreachable")}
        </p>
        <div className="mt-4">
          <Button variant="secondary" onClick={() => navigate({ to: devicePath(session.device) })}>
            {t("backToDisplay")}
          </Button>
        </div>
        <h2 className="mt-8 font-display text-lg font-bold">{t("chooseDevice")}</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 md:gap-4">
          {stations.map((station) => {
            const device = stationDevice(station.id);
            const onCount = stationEffectiveProductIds(station, products).length;
            return (
              <button
                key={station.id}
                type="button"
                onClick={() => choose(device)}
                className={`min-h-28 rounded-2xl border p-5 text-start md:p-6 transition hover:border-primary hover:bg-accent ${
                  session.device === device ? "border-primary bg-accent" : ""
                }`}
              >
                <ChefHat className="size-8 text-primary" />
                <span className="mt-3 block font-display text-lg font-bold">
                  {t("stationDisplay", { name: station.name })}
                </span>
                <span className="mt-1 block text-sm text-muted-foreground">
                  {onCount ? t("stationProductsOn", { n: onCount }) : t("stationNoCategories")}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => choose("customer")}
            className={`min-h-28 rounded-2xl border p-5 text-start md:p-6 transition hover:border-primary hover:bg-accent ${
              session.device === "customer" ? "border-primary bg-accent" : ""
            }`}
          >
            <MonitorSmartphone className="size-8 text-primary" />
            <span className="mt-3 block font-display text-lg font-bold">{t("customerDisplay")}</span>
            <span className="mt-1 block text-sm text-muted-foreground">{t("customerDeviceDesc")}</span>
          </button>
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

  const allowed = pathname === "/device" || deviceAllowsPath(session.device, pathname);
  useEffect(() => {
    if (!allowed) navigate({ to: devicePath(session.device), replace: true });
  }, [allowed, navigate, session.device]);

  if (!allowed) return <Loading message="Loading…" />;
  return (
    <LocalTransportProvider businessId={session.businessId} role="barista" device={session.device}>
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
 * login -> business setup (first time) -> choose display device -> device page.
 * The chosen device is remembered per user+business on this browser.
 */
export function DeviceGate({ pathname, children }: { pathname: string; children: ReactNode }) {
  const navigate = useNavigate();
  const { authReady, user, business, businesses, connecting, connect, notice } = useCloudPos();
  const stationSession = useStationSession();
  // The saved choice is the single source of truth, read synchronously and
  // updated the moment the picker saves a pick. Mirroring it into state via
  // effects raced: picking Cashier from a station navigated to "/" while
  // state still held the station, "/" looked blocked, and the gate
  // redirected straight back to the station display.
  const device = useSyncExternalStore(
    subscribeDeviceChoice,
    () => (user && business ? readSavedDevice(user.id, business.id) : null),
    () => null,
  );

  const settings = usePos((s) => s.settings);
  const products = usePos((s) => s.products);
  const stations = getStations(settings);
  const allowed = business ? allowedDevices(business.role, stations) : [];
  const validDevice = device && allowed.includes(device) ? device : null;
  const blocked = Boolean(
    validDevice && pathname !== "/device" && !deviceAllowsPath(validDevice, pathname),
  );

  useEffect(() => {
    if (!blocked || !validDevice || !user || !business) return;
    // Re-read the saved choice at redirect time: a fresh explicit pick
    // always wins over whatever device this render was based on.
    const target = deviceRedirectPath(
      validDevice,
      readSavedDevice(user.id, business.id),
      pathname,
      allowed,
    );
    if (target) navigate({ to: target, replace: true });
    // `allowed` is rebuilt every render; blocked/validDevice/pathname are
    // the changes that can make a redirect newly necessary.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocked, validDevice, pathname, user, business, navigate]);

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
      <LocalTransportProvider businessId={business.id} role={business.role} device={validDevice}>
        {children}
      </LocalTransportProvider>
    );
  }
  if (!validDevice) {
    return (
      <LocalTransportProvider businessId={business.id} role={business.role} device={null}>
        <DevicePicker />
      </LocalTransportProvider>
    );
  }
  if (blocked) return <Loading message="Loading…" />;

  return (
    <LocalTransportProvider businessId={business.id} role={business.role} device={validDevice}>
      <SyncBanner />
      {children}
    </LocalTransportProvider>
  );
}

import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { ChefHat, LogIn, MonitorSmartphone } from "lucide-react";
import { signIn, signUp, useSession } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AppLogo } from "@/components/pos/AppLogo";
import { playPartnershipSplash } from "@/components/pos/BootSplash";
import {
  getPosState,
  getStations,
  pos,
  replacePosState,
  stationEffectiveProductIds,
} from "@/lib/pos-store";
import {
  clearSavedDevices,
  customerDisplayScopeForStation,
  devicePath,
  saveCustomerDisplay,
  stationDevice,
  type DeviceKind,
} from "@/lib/device";
import {
  fetchLocalSnapshot,
  isValidPairingCode,
  LocalConnectError,
  mergeLocalSnapshot,
  parseLocalEndpoint,
  saveLocalCodeOverride,
  saveLocalEndpoint,
  type LocalSnapshot,
} from "@/lib/local-transport";
import { saveStationSession, stationStorageKey, useStationSession } from "@/lib/station-session";
import { useT } from "@/lib/i18n";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Sign in — Alanzalon Enterprise POS" },
      { name: "description", content: "Sign in to Alanzalon Enterprise POS." },
    ],
  }),
  component: Login,
});

function Login() {
  const navigate = useNavigate();
  const { t } = useT();
  const { session, loading } = useSession();
  const stationSession = useStationSession();
  const [choice, setChoice] = useState<"login" | "station">("login");
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Add-this-device-as-station flow (no account login).
  const [ipInput, setIpInput] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [stationError, setStationError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [snapshot, setSnapshot] = useState<LocalSnapshot | null>(null);
  const [endpoint, setEndpoint] = useState<{ host: string; port: number } | null>(null);

  useEffect(() => { pos.hydrate(); }, []);
  useEffect(() => {
    if (!loading && session) navigate({ to: "/" });
  }, [loading, session, navigate]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (mode === "signin") {
        const data = await signIn(email.trim(), password);
        // No device picker: a fresh log in is the Cashier (local
        // server). Forget any display choice the old picker saved.
        if (data.user) clearSavedDevices(data.user.id);
        playPartnershipSplash();
        navigate({ to: "/" });
      } else {
        const data = await signUp(email.trim(), password);
        if (data.session) {
          if (data.user) clearSavedDevices(data.user.id);
          playPartnershipSplash();
          navigate({ to: "/" });
        } else {
          setNotice("Account created. Check your email to confirm, then sign in.");
          setMode("signin");
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function onConnectStation(e: FormEvent) {
    e.preventDefault();
    setStationError(null);
    const parsed = parseLocalEndpoint(ipInput);
    if (!parsed) { setStationError(t("localInvalidIp")); return; }
    if (!isValidPairingCode(codeInput)) { setStationError(t("localInvalidCode")); return; }
    setConnecting(true);
    try {
      const snap = await fetchLocalSnapshot(parsed, codeInput);
      setEndpoint(parsed);
      setSnapshot(snap);
    } catch (err) {
      const kind = err instanceof LocalConnectError ? err.kind : "unreachable";
      setStationError(
        kind === "badCode" ? t("stationBadCode")
        : kind === "noSnapshot" ? t("stationNoSnapshot")
        : t("stationUnreachable"),
      );
    } finally {
      setConnecting(false);
    }
  }

  function chooseStationDisplay(device: DeviceKind) {
    if (!snapshot || !endpoint) return;
    saveLocalEndpoint(snapshot.businessId, `${endpoint.host}:${endpoint.port}`);
    saveLocalCodeOverride(snapshot.businessId, codeInput);
    // The explicit pick wins over any earlier toggle state.
    saveCustomerDisplay(
      customerDisplayScopeForStation(snapshot.businessId),
      device === "customer",
    );
    saveStationSession({
      businessId: snapshot.businessId,
      storeName: snapshot.store?.name ?? "",
      host: endpoint.host,
      port: endpoint.port,
      code: codeInput,
      device,
    });
    const { patch } = mergeLocalSnapshot(getPosState(), snapshot, [], {
      includeCart: device === "customer",
    });
    replacePosState(patch, stationStorageKey(snapshot.businessId));
    playPartnershipSplash({
      name: snapshot.store?.name ?? "",
      logo: snapshot.store?.logo ?? null,
    });
    navigate({ to: devicePath(device) });
  }

  const stations = snapshot ? getStations(snapshot.settings) : [];

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-8">
      <div className="w-full max-w-sm rounded-2xl border bg-card p-8 md:max-w-md md:p-10 shadow-sm">
        <div className="mb-6 text-center">
          <AppLogo className="mx-auto mb-3 size-24 rounded-xl bg-card object-contain md:size-28" />
          <h1 className="text-xl font-semibold">Alanzalon Enterprise POS</h1>
          <p className="text-sm text-muted-foreground">
            {choice === "login"
              ? mode === "signin" ? "Sign in to continue" : "Create your account"
              : t("addStationDevice")}
          </p>
        </div>

        <div className="mb-6 grid grid-cols-2 gap-2" role="tablist">
          <Button
            type="button"
            variant={choice === "login" ? "default" : "outline"}
            className="min-h-12"
            onClick={() => setChoice("login")}
          >
            <LogIn /> {t("logInChoice")}
          </Button>
          <Button
            type="button"
            variant={choice === "station" ? "default" : "outline"}
            className="min-h-12"
            onClick={() => setChoice("station")}
          >
            <MonitorSmartphone /> {t("addStationDevice")}
          </Button>
        </div>

        {stationSession && choice === "station" && !snapshot && (
          <div className="mb-4 rounded-xl bg-muted px-4 py-3 text-sm">
            {t("stationConnectedTo", { ip: stationSession.host })}
            <Button
              type="button"
              variant="secondary"
              className="mt-2 w-full"
              onClick={() => navigate({ to: devicePath(stationSession.device) })}
            >
              {t("backToDisplay")}
            </Button>
          </div>
        )}

        {choice === "login" ? (
          <>
            <form onSubmit={onSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@store.com"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </div>

              {error && <p className="text-sm text-destructive">{error}</p>}
              {notice && <p className="text-sm text-green-600">{notice}</p>}

              <Button type="submit" className="min-h-12 w-full text-base" disabled={busy || loading}>
                {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
              </Button>
            </form>

            <p className="mt-6 text-center text-sm text-muted-foreground">
              {mode === "signin" ? "No account yet? " : "Already have an account? "}
              <button
                type="button"
                className="font-medium text-primary underline-offset-4 hover:underline"
                onClick={() => {
                  setMode(mode === "signin" ? "signup" : "signin");
                  setError(null);
                  setNotice(null);
                }}
              >
                {mode === "signin" ? "Create one" : "Sign in"}
              </button>
            </p>
          </>
        ) : snapshot ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {t("stationChooseDisplay", { store: snapshot.store?.name || "Cashier" })}
            </p>
            {stations.map((station) => {
              const onCount = stationEffectiveProductIds(station, snapshot.products).length;
              return (
                <button
                  key={station.id}
                  type="button"
                  onClick={() => chooseStationDisplay(stationDevice(station.id))}
                  className="flex min-h-20 w-full items-center gap-3 rounded-2xl border p-4 text-start transition hover:border-primary hover:bg-accent"
                >
                  <ChefHat className="size-7 shrink-0 text-primary" />
                  <span>
                    <span className="block font-display text-base font-bold">
                      {t("stationDisplay", { name: station.name })}
                    </span>
                    <span className="block text-sm text-muted-foreground">
                      {onCount ? t("stationProductsOn", { n: onCount }) : t("stationNoCategories")}
                    </span>
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => chooseStationDisplay("customer")}
              className="flex min-h-20 w-full items-center gap-3 rounded-2xl border p-4 text-start transition hover:border-primary hover:bg-accent"
            >
              <MonitorSmartphone className="size-7 shrink-0 text-primary" />
              <span>
                <span className="block font-display text-base font-bold">{t("customerDisplay")}</span>
                <span className="block text-sm text-muted-foreground">{t("customerDeviceDesc")}</span>
              </span>
            </button>
            <Button
              type="button"
              variant="ghost"
              className="w-full"
              onClick={() => { setSnapshot(null); setStationError(null); }}
            >
              {t("cancel")}
            </Button>
          </div>
        ) : (
          <form onSubmit={onConnectStation} className="space-y-4">
            <p className="text-sm text-muted-foreground">{t("addStationHint")}</p>
            <div className="space-y-2">
              <Label htmlFor="station-cashier-ip">{t("localCashierIp")}</Label>
              <Input
                id="station-cashier-ip"
                dir="ltr"
                inputMode="decimal"
                required
                placeholder="192.168.1.50"
                value={ipInput}
                onChange={(e) => { setIpInput(e.target.value); setStationError(null); }}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="station-pairing-code">{t("localPairingCode")}</Label>
              <Input
                id="station-pairing-code"
                dir="ltr"
                inputMode="numeric"
                required
                maxLength={6}
                placeholder="123456"
                value={codeInput}
                onChange={(e) => { setCodeInput(e.target.value.replace(/\D/g, "")); setStationError(null); }}
              />
            </div>
            {stationError && <p role="alert" className="text-sm text-destructive">{stationError}</p>}
            <Button type="submit" className="min-h-12 w-full text-base" disabled={connecting}>
              {connecting ? t("stationConnecting") : t("stationConnect")}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}

import { useState } from "react";
import { Wifi, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCloudPos } from "./CloudPosProvider";
import { readSavedDevice } from "@/lib/device";
import { useT } from "@/lib/i18n";
import {
  generatePairingCode,
  isValidPairingCode,
  localBridge,
  parseLocalEndpoint,
  readLocalCodeOverride,
  readLocalEndpoint,
  saveLocalCodeOverride,
  saveLocalEndpoint,
  useLocalStatus,
} from "@/lib/local-transport";
import { pos, usePos } from "@/lib/pos-store";

/** Small Local / Cloud status chip for Cashier and station headers. */
export function LocalStatusChip() {
  const { t } = useT();
  const status = useLocalStatus();
  if (status.mode === "off") return null;
  const local = status.mode === "local" || status.mode === "server";
  const label = status.mode === "server"
    ? `${t("localServer")} ${status.ip ?? ""}${status.clients ? ` · ${t("localStationsConnected", { n: status.clients })}` : ""}`
    : status.mode === "local"
      ? `${t("localConnected")} ${status.ip ?? ""}`
      : t("cloudOnly");
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full bg-shell-2 px-2.5 py-1 text-[11px] font-semibold text-shell-foreground"
      title={status.message ?? label}
    >
      <span className={`size-2 rounded-full ${local ? "bg-success animate-pulse" : "bg-warning"}`} />
      {local ? <Wifi className="size-3.5" /> : <WifiOff className="size-3.5" />}
      <span dir="ltr">{label}</span>
    </span>
  );
}

/**
 * Local (IP / Wi-Fi) connection card.
 * Cashier device: shows the server IP + pairing code stations type in.
 * Station/Customer device: enter the Cashier IP (+ code if it did not
 * arrive via cloud settings) and connect. Shown in Admin -> POS Settings
 * and on the Station picker (station devices cannot open Admin).
 */
export function LocalConnectionCard() {
  const { t } = useT();
  const { user, business } = useCloudPos();
  const settings = usePos((s) => s.settings);
  const status = useLocalStatus();
  const [ipInput, setIpInput] = useState(() =>
    business ? (readLocalEndpoint(business.id)?.host ?? "") : "",
  );
  const [codeInput, setCodeInput] = useState(() =>
    business ? (readLocalCodeOverride(business.id) ?? "") : "",
  );
  const [error, setError] = useState("");

  if (!user || !business) return null;
  const device = readSavedDevice(user.id, business.id);
  const isCashier = device === "cashier";
  const pairingCode = isValidPairingCode(settings.localPairingCode)
    ? settings.localPairingCode
    : null;
  const canManageCode = business.role === "owner" || business.role === "admin";

  if (isCashier) {
    return (
      <div className="space-y-3 rounded-2xl border p-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Wifi className="size-4" /> {t("localConnection")}
        </h3>
        <p className="text-xs text-muted-foreground">{t("localCashierHint")}</p>
        {status.mode === "server" && status.ip ? (
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">{t("localCashierIp")}</p>
            <p dir="ltr" className="font-display text-3xl font-bold tracking-wide">
              {status.ip}
              <span className="text-lg text-muted-foreground">:{status.port ?? 8787}</span>
            </p>
            <p className="text-xs text-muted-foreground">
              {t("localStationsConnected", { n: status.clients ?? 0 })}
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {localBridge() ? (status.message ?? t("localServerStarting")) : t("localNeedsApp")}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <p className="text-xs text-muted-foreground">{t("localPairingCode")}</p>
            <p dir="ltr" className="font-display text-2xl font-bold tracking-[0.3em]">
              {pairingCode ?? "------"}
            </p>
          </div>
          {canManageCode && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => pos.setLocalPairingCode(generatePairingCode())}
            >
              {pairingCode ? t("localRegenerateCode") : t("localCreateCode")}
            </Button>
          )}
        </div>
        {pairingCode && canManageCode && (
          <p className="text-xs text-muted-foreground">{t("localRegenerateHint")}</p>
        )}
      </div>
    );
  }

  const connected = status.mode === "local";
  return (
    <div className="space-y-3 rounded-2xl border p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        {connected ? <Wifi className="size-4" /> : <WifiOff className="size-4" />}
        {t("localConnection")}
      </h3>
      <p className="text-xs text-muted-foreground">{t("localStationHint")}</p>
      <p className="text-sm font-medium" role="status">
        {connected
          ? `${t("localConnected")} ${status.ip ?? ""}`
          : status.message ?? t("cloudOnly")}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="local-cashier-ip">{t("localCashierIp")}</Label>
          <Input
            id="local-cashier-ip"
            dir="ltr"
            inputMode="decimal"
            placeholder="192.168.1.50"
            value={ipInput}
            onChange={(e) => { setIpInput(e.target.value); setError(""); }}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="local-pairing-code">{t("localPairingCode")}</Label>
          <Input
            id="local-pairing-code"
            dir="ltr"
            inputMode="numeric"
            maxLength={6}
            placeholder={pairingCode ?? "123456"}
            value={codeInput}
            onChange={(e) => { setCodeInput(e.target.value.replace(/\D/g, "")); setError(""); }}
          />
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          onClick={() => {
            const endpoint = parseLocalEndpoint(ipInput);
            if (!endpoint) { setError(t("localInvalidIp")); return; }
            if (codeInput && !isValidPairingCode(codeInput)) { setError(t("localInvalidCode")); return; }
            saveLocalEndpoint(business.id, `${endpoint.host}:${endpoint.port}`);
            saveLocalCodeOverride(business.id, codeInput || null);
            setError("");
          }}
        >
          {t("localConnect")}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            saveLocalEndpoint(business.id, null);
            setIpInput("");
          }}
        >
          {t("localDisconnect")}
        </Button>
      </div>
    </div>
  );
}

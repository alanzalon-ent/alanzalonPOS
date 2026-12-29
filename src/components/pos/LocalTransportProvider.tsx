import { useEffect, useRef, type ReactNode } from "react";
import type { BusinessRole } from "@/lib/cloud-pos-data";
import type { DeviceKind } from "@/lib/device";
import {
  buildLocalSnapshot,
  generatePairingCode,
  getPendingActions,
  initPendingActions,
  isValidPairingCode,
  localBaseUrl,
  localBridge,
  mergeLocalSnapshot,
  readAppliedActionIds,
  readLocalCodeOverride,
  readLocalEndpoint,
  registerPendingFlusher,
  saveAppliedActionIds,
  setLocalStatus,
  setPendingActions,
  type LocalServerInfo,
  type LocalSnapshot,
  type LocalStationAction,
} from "@/lib/local-transport";
import { getPosState, pos, replacePosState, usePos } from "@/lib/pos-store";

/**
 * Runs the local (IP / shop Wi-Fi) transport for the chosen device,
 * in parallel with cloud sync:
 * - Cashier device: starts the native server in the Android shell,
 *   publishes shop snapshots, applies station Mark Ready / Recall
 *   actions (which then also flow into the cloud queue).
 * - Station / Customer device: long-polls the Cashier IP for snapshots
 *   and POSTs station actions back; falls back to cloud-only when the
 *   Cashier is unreachable, exactly as before.
 */
export function LocalTransportProvider({
  businessId,
  role,
  device,
  children,
}: {
  businessId: string;
  role: BusinessRole;
  device: DeviceKind | null;
  children: ReactNode;
}) {
  const orders = usePos((s) => s.orders);
  const products = usePos((s) => s.products);
  const settings = usePos((s) => s.settings);
  const store = usePos((s) => s.store);
  const cart = usePos((s) => s.cart);
  const appliedIds = useRef<string[]>([]);
  const publishTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pairingCode = isValidPairingCode(settings.localPairingCode)
    ? settings.localPairingCode
    : null;
  const isCashier = device === "cashier";

  // Owner/admin Cashier generates the pairing code once; it syncs via
  // settings so station devices learn it from the cloud automatically.
  useEffect(() => {
    if (isCashier && !pairingCode && (role === "owner" || role === "admin")) {
      pos.setLocalPairingCode(generatePairingCode());
    }
  }, [isCashier, pairingCode, role]);

  /* ---------------- Cashier: local server ---------------- */
  useEffect(() => {
    if (!isCashier) return;
    const bridge = localBridge();
    if (!bridge) {
      setLocalStatus({ mode: "cloud", message: "Local server needs the Android app on the Cashier device." });
      return;
    }
    if (!pairingCode) {
      setLocalStatus({ mode: "error", message: "No pairing code yet. An owner/admin must open the Cashier once to create it." });
      return;
    }
    appliedIds.current = readAppliedActionIds(businessId);
    let info: LocalServerInfo | null = null;
    try {
      info = JSON.parse(bridge.startServer(businessId, pairingCode)) as LocalServerInfo;
    } catch {
      info = null;
    }
    if (!info?.running) {
      setLocalStatus({ mode: "error", message: info?.error ?? "Local server could not start." });
      return;
    }
    const publish = () => {
      try {
        bridge.publish(JSON.stringify(
          buildLocalSnapshot(getPosState(), businessId, appliedIds.current),
        ));
      } catch { /* server stopped; status poll below will surface it */ }
    };
    publish();

    const poll = setInterval(() => {
      try {
        const actions = JSON.parse(bridge.pollActions()) as LocalStationAction[];
        let changed = false;
        for (const action of actions) {
          if (action.businessId !== businessId) continue;
          if (!appliedIds.current.includes(action.id)) {
            if (action.type === "markReady") pos.markReady(action.orderId, action.stationId, action.at);
            else pos.recallStationTicket(action.orderId, action.stationId);
            appliedIds.current = [...appliedIds.current, action.id].slice(-200);
            changed = true;
          }
        }
        if (actions.length) {
          bridge.ackActions(JSON.stringify(actions.map((a) => a.id)));
          saveAppliedActionIds(businessId, appliedIds.current);
        }
        if (changed) publish();
        const next = JSON.parse(bridge.getServerInfo()) as LocalServerInfo;
        setLocalStatus(next.running
          ? { mode: "server", ip: next.ip, port: next.port, clients: next.clients }
          : { mode: "error", message: next.error ?? "Local server stopped." });
      } catch {
        setLocalStatus({ mode: "error", message: "Local server is not responding." });
      }
    }, 800);

    return () => {
      clearInterval(poll);
      try { bridge.stopServer(); } catch { /* already stopped */ }
      setLocalStatus({ mode: "off" });
    };
  }, [isCashier, pairingCode, businessId]);

  // Publish on every relevant change (debounced). The native server
  // bumps its sequence and wakes long-polling stations immediately.
  useEffect(() => {
    if (!isCashier) return;
    const bridge = localBridge();
    if (!bridge || !pairingCode) return;
    if (publishTimer.current) clearTimeout(publishTimer.current);
    publishTimer.current = setTimeout(() => {
      try {
        bridge.publish(JSON.stringify(
          buildLocalSnapshot(getPosState(), businessId, appliedIds.current),
        ));
      } catch { /* not running yet */ }
    }, 120);
    return () => {
      if (publishTimer.current) clearTimeout(publishTimer.current);
    };
  }, [isCashier, pairingCode, businessId, orders, products, settings, store, cart]);

  /* ---------------- Station / Customer: local client ---------------- */
  useEffect(() => {
    if (!device || isCashier) return;
    initPendingActions(businessId);
    let cancelled = false;
    let since = 0;
    let abort: AbortController | null = null;

    const headers = (code: string) => ({
      "X-Alanzalon-Token": code,
      "X-Alanzalon-Business": businessId,
      "Content-Type": "application/json",
    });

    const flushPending = async () => {
      const endpoint = readLocalEndpoint(businessId);
      const code = readLocalCodeOverride(businessId) ?? getPosState().settings.localPairingCode;
      if (!endpoint || !isValidPairingCode(code)) return;
      for (const action of [...getPendingActions()]) {
        try {
          const response = await fetch(`${localBaseUrl(endpoint)}/action`, {
            method: "POST",
            headers: headers(code),
            body: JSON.stringify(action),
          });
          if (!response.ok) return; // keep queued; retry on next cycle
        } catch {
          return; // Cashier unreachable; cloud queue still carries it
        }
      }
    };
    registerPendingFlusher(() => void flushPending());

    const loop = async () => {
      while (!cancelled) {
        const endpoint = readLocalEndpoint(businessId);
        const code = readLocalCodeOverride(businessId) ?? getPosState().settings.localPairingCode;
        if (!endpoint || !isValidPairingCode(code)) {
          setLocalStatus({ mode: "cloud", message: "Cloud only — set the Cashier IP to connect locally." });
          await new Promise((resolve) => setTimeout(resolve, 2000));
          continue;
        }
        try {
          abort = new AbortController();
          const timeout = setTimeout(() => abort?.abort(), 30000);
          const response = await fetch(
            `${localBaseUrl(endpoint)}/state?since=${since}`,
            { headers: headers(code), signal: abort.signal },
          );
          clearTimeout(timeout);
          if (response.status === 401 || response.status === 403) {
            setLocalStatus({ mode: "error", ip: endpoint.host, port: endpoint.port, message: "Pairing code does not match the Cashier." });
            await new Promise((resolve) => setTimeout(resolve, 4000));
            continue;
          }
          if (!response.ok) throw new Error(`Local server ${response.status}`);
          const body = await response.json() as {
            seq: number;
            unchanged?: boolean;
            snapshot?: LocalSnapshot;
          };
          since = body.seq;
          setLocalStatus({ mode: "local", ip: endpoint.host, port: endpoint.port });
          if (!body.unchanged && body.snapshot && body.snapshot.businessId === businessId) {
            const { patch, remainingPending } = mergeLocalSnapshot(
              getPosState(),
              body.snapshot,
              getPendingActions(),
              { includeCart: device === "customer" },
            );
            setPendingActions(remainingPending);
            // Bypass cloud persistence: this state came from the Cashier,
            // which already queues it for cloud. No echo, no duplicates.
            replacePosState(patch);
          }
          void flushPending();
        } catch {
          if (cancelled) return;
          setLocalStatus({ mode: "cloud", ip: endpoint.host, port: endpoint.port, message: "Cashier not reachable on Wi-Fi — cloud only." });
          since = 0;
          await new Promise((resolve) => setTimeout(resolve, 3000));
        }
      }
    };
    void loop();

    return () => {
      cancelled = true;
      abort?.abort();
      registerPendingFlusher(null);
      setLocalStatus({ mode: "off" });
    };
  }, [device, isCashier, businessId]);

  return <>{children}</>;
}

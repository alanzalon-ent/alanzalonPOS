import { useSyncExternalStore } from "react";
import { isDeviceKind, type DeviceKind } from "./device";
import { isValidPairingCode, parseLocalEndpoint } from "./local-transport";

/**
 * A no-login station session: this device was added as a station from
 * the Log In page and talks only to the Cashier local server on the
 * shop Wi-Fi. It holds no Supabase credentials — the pairing code is
 * the local credential, and the Cashier (signed in) serves the data
 * and applies Mark Ready / Recall actions into its cloud queue.
 */
export interface StationSession {
  businessId: string;
  storeName: string;
  host: string;
  port: number;
  code: string;
  /** Station display or Customer display only — never Cashier. */
  device: DeviceKind;
}

const STORAGE_KEY = "alanzalon-pos-station-session";
const listeners = new Set<() => void>();
let memory: StationSession | null | undefined;

export const stationStorageKey = (businessId: string) =>
  `alanzalon-pos-station-${businessId}`;

export function parseStationSession(raw: string | null): StationSession | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<StationSession>;
    if (
      typeof value.businessId !== "string" || !value.businessId ||
      typeof value.host !== "string" ||
      typeof value.port !== "number" ||
      !isValidPairingCode(value.code) ||
      !isDeviceKind(value.device) || value.device === "cashier"
    ) return null;
    const endpoint = parseLocalEndpoint(`${value.host}:${value.port}`);
    if (!endpoint) return null;
    return {
      businessId: value.businessId,
      storeName: typeof value.storeName === "string" ? value.storeName : "",
      host: endpoint.host,
      port: endpoint.port,
      code: value.code,
      device: value.device,
    };
  } catch {
    return null;
  }
}

export function readStationSession(): StationSession | null {
  if (memory !== undefined) return memory;
  if (typeof window === "undefined") return null;
  try {
    memory = parseStationSession(localStorage.getItem(STORAGE_KEY));
  } catch {
    memory = null;
  }
  return memory;
}

function notify() {
  listeners.forEach((listener) => listener());
}

export function saveStationSession(session: StationSession) {
  memory = session;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch { /* in-memory copy still applies this session */ }
  notify();
}

export function clearStationSession() {
  memory = null;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch { /* already gone */ }
  notify();
}

export function subscribeStationSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useStationSession(): StationSession | null {
  return useSyncExternalStore(subscribeStationSession, readStationSession, () => null);
}

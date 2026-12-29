/**
 * Offline identity/business cache.
 *
 * The POS must open with no internet after it has been used online once:
 * the Supabase access token expires within the hour and cannot refresh
 * offline, and the business list comes from the cloud. So the last known
 * signed-in user and their businesses are cached on the device and used
 * only when the real session/cloud lookup fails (offline or refresh
 * error). This grants no cloud access by itself — Supabase RLS still
 * guards every cloud call; it only lets the device open its own saved
 * POS snapshot, queue orders, and talk to stations over the local IP
 * connection until internet returns. Cleared on sign-out.
 */

export type CachedIdentity = { userId: string; email: string };
export type CachedBusiness = {
  id: string;
  name: string;
  currency: string;
  role: "owner" | "admin" | "cashier" | "barista";
};

const IDENTITY_KEY = "alanzalon-pos-offline-identity";
const businessesKey = (userId: string) => `alanzalon-pos-offline-businesses-${userId}`;
const ROLES = new Set(["owner", "admin", "cashier", "barista"]);

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function cacheOfflineIdentity(identity: CachedIdentity) {
  try {
    storage()?.setItem(IDENTITY_KEY, JSON.stringify(identity));
  } catch { /* storage full/blocked: offline open just won't be available */ }
}

export function readOfflineIdentity(): CachedIdentity | null {
  try {
    const raw = storage()?.getItem(IDENTITY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedIdentity>;
    if (typeof parsed.userId !== "string" || !parsed.userId) return null;
    return { userId: parsed.userId, email: typeof parsed.email === "string" ? parsed.email : "" };
  } catch {
    return null;
  }
}

export function clearOfflineIdentity() {
  try {
    const identity = readOfflineIdentity();
    storage()?.removeItem(IDENTITY_KEY);
    if (identity) storage()?.removeItem(businessesKey(identity.userId));
  } catch { /* ignore */ }
}

export function cacheOfflineBusinesses(userId: string, businesses: CachedBusiness[]) {
  try {
    storage()?.setItem(businessesKey(userId), JSON.stringify(businesses));
  } catch { /* ignore */ }
}

export function readOfflineBusinesses(userId: string): CachedBusiness[] {
  try {
    const raw = storage()?.getItem(businessesKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((b): b is CachedBusiness => Boolean(
      b && typeof b === "object" &&
      typeof (b as CachedBusiness).id === "string" && (b as CachedBusiness).id &&
      typeof (b as CachedBusiness).name === "string" &&
      typeof (b as CachedBusiness).currency === "string" &&
      ROLES.has((b as CachedBusiness).role),
    ));
  } catch {
    return [];
  }
}

/**
 * Use the cached identity only when the real session is missing because
 * it could not be verified/refreshed (offline, or the refresh call
 * errored). A clean "no session" while online means signed out — the
 * login screen must show.
 */
export function shouldUseOfflineIdentity(input: {
  hasSession: boolean;
  sessionError: boolean;
  online: boolean;
}): boolean {
  if (input.hasSession) return false;
  return input.sessionError || !input.online;
}

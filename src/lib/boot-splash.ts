import { appLogoSrc, DEFAULT_APP_LOGO, parsePosSnapshot } from "./pos-store";

/**
 * Pre-login flash timeline (ms from first paint): the Alanzalon
 * Enterprise logo alone fades in and out in about half a second,
 * then the Log In page (or the already signed-in POS) is revealed.
 * No store logo here — before sign-in the store is not known yet.
 * hardStopMs guarantees the overlay is gone even if timers stall.
 */
export const BOOT_SPLASH_TIMELINE = {
  fadeInMs: 200,
  fadeOutAtMs: 400,
  fadeOutMs: 200,
  hardStopMs: 700,
} as const;

/**
 * Post-login "partnership" animation timeline (ms): the store logo
 * and the Alanzalon Enterprise logo slide in side by side with a
 * handshake between them, the store name and "Powered by Alanzalon
 * Enterprise" underneath, then fade out into the POS — two seconds
 * in total (Ejay, 2026-12-31). Played once at the login /
 * station-connect moment only, never on a plain page refresh. If
 * the store brand is not known yet (first login on a device),
 * waitForBrandMs caps how long the overlay holds the AE logo while
 * cloud settings land before it plays with whatever it has — the
 * wait never blocks sign-in itself.
 */
export const PARTNERSHIP_TIMELINE = {
  enterMs: 700,
  fadeOutAtMs: 1560,
  fadeOutMs: 440,
  hardStopMs: 2000,
  waitForBrandMs: 600,
} as const;

export interface StoreBrand {
  name: string;
  logo: string | null;
}

type StorageLike = Pick<Storage, "length" | "key" | "getItem">;

function isSnapshotKey(key: string): boolean {
  if (key === "alanzalon-pos-v2") return true;
  return (
    key.startsWith("alanzalon-pos-cloud-") &&
    !key.endsWith("-queue") &&
    !key.endsWith("-revision")
  );
}

/**
 * Store logo for the opening animation, read synchronously from this
 * device's cached POS snapshot so the swap never waits on the cloud.
 * Returns null when there is no uploaded logo with the toggle ON
 * (the splash then holds the Alanzalon Enterprise default).
 */
export function findCachedStoreLogo(storage: StorageLike): string | null {
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (!key || !isSnapshotKey(key)) continue;
      let snapshot: ReturnType<typeof parsePosSnapshot>;
      try {
        snapshot = parsePosSnapshot(storage.getItem(key));
      } catch {
        continue;
      }
      if (!snapshot?.settings || !snapshot.store) continue;
      const src = appLogoSrc(snapshot.settings, snapshot.store);
      if (src !== DEFAULT_APP_LOGO) return src;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Store brand (name + uploaded logo) for the partnership animation,
 * read synchronously from this device's cached POS snapshot so it
 * never waits on the cloud. Unlike findCachedStoreLogo this ignores
 * the app-logo toggle: the partnership screen always pairs the
 * client's own logo with the Alanzalon Enterprise logo when one was
 * uploaded. Returns null when no real store is cached yet.
 */
export function findCachedStoreBrand(storage: StorageLike): StoreBrand | null {
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (!key || !isSnapshotKey(key)) continue;
      let snapshot: ReturnType<typeof parsePosSnapshot>;
      try {
        snapshot = parsePosSnapshot(storage.getItem(key));
      } catch {
        continue;
      }
      const store = snapshot?.store;
      if (!store) continue;
      const name = (store.name ?? "").trim();
      const logo = (store.logo ?? "").trim() || null;
      if (!logo && (!name || name === "Your Store")) continue;
      return { name, logo };
    }
  } catch {
    return null;
  }
  return null;
}

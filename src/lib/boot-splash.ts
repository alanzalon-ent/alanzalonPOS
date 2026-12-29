import { appLogoSrc, DEFAULT_APP_LOGO, parsePosSnapshot } from "./pos-store";

/**
 * Opening animation timeline (ms from first paint):
 * AE default logo fades in -> fast swap to the store logo (when the
 * uploaded-logo toggle is ON) -> whole splash fades out, POS revealed.
 * hardStopMs guarantees the overlay is gone even if timers/images stall.
 */
export const BOOT_SPLASH_TIMELINE = {
  fadeInMs: 400,
  swapAtMs: 700,
  swapMs: 250,
  fadeOutAtMs: 1150,
  fadeOutMs: 400,
  hardStopMs: 1900,
} as const;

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

import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import {
  assertCloudChangeAllowed,
  buildCloudPatch,
  cloudDeviceStorageKey,
  cloudQueueStorageKey,
  cloudRowsToSnapshot,
  hasCloudChanges,
  prepareLocalImport,
  type BusinessRole,
  type CloudPatch,
  type PendingCloudOperation,
} from "./cloud-pos-data";
import {
  emptyPosState,
  getPosState,
  installPosPersistence,
  readLocalPosSnapshot,
  readStoredPosSnapshot,
  replacePosState,
  type PosPersistence,
  type State,
} from "./pos-store";

export type CloudSyncStatus = "loading" | "saving" | "saved" | "error" | "offline";
export type CloudSyncNotice = { status: CloudSyncStatus; message: string; pending: number };

type CloudPosSessionOptions = {
  userId: string;
  businessId: string;
  role: BusinessRole;
  onNotice: (notice: CloudSyncNotice) => void;
};

const asJson = (value: unknown) => value as Json;
const isSyncConflict = (message: string) => message.includes("SYNC_CONFLICT");

function readQueue(key: string): PendingCloudOperation[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((operation): operation is PendingCloudOperation => Boolean(
      operation && typeof operation === "object" &&
      typeof (operation as PendingCloudOperation).id === "string" &&
      (operation as PendingCloudOperation).patch && typeof (operation as PendingCloudOperation).patch === "object",
    ));
  } catch { return []; }
}

export async function fetchCloudRevision(businessId: string) {
  const { data, error } = await supabase.from("pos_sync_state").select("revision").eq("business_id", businessId).maybeSingle();
  if (error) throw error;
  return data?.revision ?? 0;
}

export async function fetchCloudSnapshot(userId: string, businessId: string, role: BusinessRole) {
  const canReadShifts = role !== "barista";
  const businessQuery = supabase.from("businesses").select("*").eq("id", businessId).single();
  const settingsQuery = supabase.from("pos_settings").select("*").eq("business_id", businessId).maybeSingle();
  const productsQuery = supabase.from("products").select("*").eq("business_id", businessId).eq("active", true).order("created_at", { ascending: true }).limit(5000);
  const ordersQuery = supabase.from("orders").select("*").eq("business_id", businessId).order("created_at", { ascending: false }).limit(5000);
  const shiftsQuery = canReadShifts
    ? supabase.from("shifts").select("*").eq("business_id", businessId).order("opened_at", { ascending: false }).limit(1000)
    : Promise.resolve({ data: [], error: null });
  const movementsQuery = canReadShifts
    ? supabase.from("cash_drawer_movements").select("*").eq("business_id", businessId).order("created_at", { ascending: true }).limit(5000)
    : Promise.resolve({ data: [], error: null });
  const [business, settings, products, orders, shifts, movements, revision] = await Promise.all([
    businessQuery, settingsQuery, productsQuery, ordersQuery, shiftsQuery, movementsQuery, fetchCloudRevision(businessId),
  ]);
  for (const result of [business, settings, products, orders, shifts, movements]) {
    if (result.error) throw result.error;
  }
  if (!business.data || !products.data || !orders.data || !shifts.data || !movements.data) throw new Error("Cloud data is unavailable.");
  return {
    snapshot: cloudRowsToSnapshot({
      business: business.data,
      settings: settings.data,
      products: products.data,
      orders: orders.data,
      shifts: shifts.data,
      movements: movements.data,
      revision,
      userId,
    }),
    revision,
  };
}

/** One serialized, durable queue per user/business. SQL commit and operation IDs make retries idempotent. */
export class CloudPosSession {
  readonly userId: string;
  readonly businessId: string;
  readonly role: BusinessRole;
  readonly storageKey: string;
  private readonly queueKey: string;
  private readonly revisionKey: string;
  private readonly onNotice: (notice: CloudSyncNotice) => void;
  private queue: PendingCloudOperation[];
  private revision = 0;
  private running = false;
  private refreshing = false;
  private mutationVersion = 0;
  private refreshRequested = false;
  private disposed = false;
  private channel: ReturnType<typeof supabase.channel> | null = null;
  readonly adapter: PosPersistence;

  constructor(options: CloudPosSessionOptions) {
    this.userId = options.userId;
    this.businessId = options.businessId;
    this.role = options.role;
    this.onNotice = options.onNotice;
    this.storageKey = cloudDeviceStorageKey(options.userId, options.businessId);
    this.queueKey = cloudQueueStorageKey(options.userId, options.businessId);
    this.revisionKey = `${this.storageKey}-revision`;
    this.queue = readQueue(this.queueKey);
    this.adapter = {
      validate: (previous, next) => assertCloudChangeAllowed(this.role, previous, next),
      changed: (previous, next) => {
        const patch = buildCloudPatch(previous, next);
        if (hasCloudChanges(patch)) this.enqueue({ id: crypto.randomUUID(), patch });
      },
    };
  }

  async initialize() {
    const cached = readStoredPosSnapshot(this.storageKey);
    this.revision = this.readCachedRevision();
    // Known-offline cold start: open the saved snapshot immediately
    // instead of waiting on cloud fetches that cannot succeed.
    if (cached && typeof navigator !== "undefined" && !navigator.onLine) {
      this.applySnapshot({ ...emptyPosState(), ...cached }, true);
      installPosPersistence(this.adapter);
      this.subscribe();
      this.notify("offline", "Offline — showing this device's saved copy. Changes will sync when internet returns.");
      return;
    }
    if (this.queue.length && cached) {
      this.applySnapshot({ ...emptyPosState(), ...cached }, true);
      installPosPersistence(this.adapter);
      this.subscribe();
      this.notify("saving", "Restored pending Cloud changes on this device.");
      void this.flush();
      return;
    }
    try {
      const { snapshot, revision } = await fetchCloudSnapshot(this.userId, this.businessId, this.role);
      this.revision = revision;
      this.applySnapshot(snapshot, true);
      installPosPersistence(this.adapter);
      this.subscribe();
      this.notify("saved", "Cloud data is up to date.");
      if (this.queue.length) void this.flush();
    } catch (error) {
      if (!cached) throw error;
      this.applySnapshot({ ...emptyPosState(), ...cached }, true);
      installPosPersistence(this.adapter);
      this.subscribe();
      this.notify("offline", this.message(error, "Cloud is unavailable. Showing this device's saved copy."));
    }
  }

  private applySnapshot(snapshot: Partial<State>, resetDevice: boolean) {
    const current = getPosState();
    const next = resetDevice
      ? { ...emptyPosState(), language: current.language, ...snapshot, connected: true, storageError: false }
      : { ...snapshot, connected: true, storageError: false };
    replacePosState(next, this.storageKey);
    this.writeCachedRevision();
  }

  private subscribe() {
    if (this.disposed || this.channel) return;
    this.channel = supabase.channel(`pos-sync-${this.businessId}-${crypto.randomUUID()}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "pos_sync_state", filter: `business_id=eq.${this.businessId}` }, (payload) => {
        const row = payload.new as { revision?: number };
        const remoteRevision = typeof row.revision === "number" ? row.revision : 0;
        if (remoteRevision <= this.revision) return;
        this.refreshRequested = true;
        if (!this.running && !this.refreshing && !this.queue.length) void this.refresh();
      })
      .subscribe();
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.handleOnline);
    }
  }

  private handleOnline = () => {
    // Flush queued offline changes, then pull anything other devices
    // saved while this one was offline.
    this.refreshRequested = true;
    void this.flush();
  };

  private notify(status: CloudSyncStatus, message = "") {
    this.onNotice({ status, message, pending: this.queue.length });
  }

  private persistQueue() {
    try { localStorage.setItem(this.queueKey, JSON.stringify(this.queue)); }
    catch { this.notify("error", "Pending Cloud changes cannot be stored in this browser. Keep this page open and retry."); }
  }

  private readCachedRevision() {
    if (typeof window === "undefined") return 0;
    const value = Number(localStorage.getItem(this.revisionKey) ?? 0);
    return Number.isSafeInteger(value) && value >= 0 ? value : 0;
  }

  private writeCachedRevision() {
    try { localStorage.setItem(this.revisionKey, String(this.revision)); }
    catch { /* The POS store already reports localStorage failures. */ }
  }

  private enqueue(operation: PendingCloudOperation) {
    this.queue.push(operation);
    this.mutationVersion += 1;
    this.persistQueue();
    this.notify("saving", `${this.queue.length} Cloud change${this.queue.length === 1 ? "" : "s"} pending.`);
    void this.flush();
  }

  async importLocalData() {
    if (this.role !== "owner" && this.role !== "admin") throw new Error("Only owners or admins can import browser data.");
    if (this.queue.length || this.revision !== 0) throw new Error("Import is only available while this Cloud business is empty and fully saved.");
    const local = readLocalPosSnapshot();
    if (!local) throw new Error("No valid browser-local POS data was found on this device.");
    this.enqueue({ id: crypto.randomUUID(), patch: prepareLocalImport(local), import: true });
    await this.flush();
    if (this.queue.length) throw new Error("The import is still pending. Check the Cloud error and retry.");
  }

  async flush() {
    if (this.running || this.disposed) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      // Keep everything queued; the online listener flushes on reconnect.
      if (this.queue.length) {
        this.notify("offline", "Offline — changes are queued on this device and will sync when internet returns.");
      }
      return;
    }
    if (!this.queue.length) {
      if (this.refreshRequested) await this.refresh();
      return;
    }
    this.running = true;
    this.notify("saving", "Saving Cloud changes…");
    try {
      while (this.queue.length && !this.disposed) {
        const operation = this.queue[0];
        if (!operation) break;
        try {
          const { data, error } = await supabase.rpc("commit_pos_changes", {
            _business_id: this.businessId,
            _expected_revision: this.revision,
            _operation_id: operation.id,
            _patch: asJson(operation.patch),
            _import: operation.import ?? false,
          });
          if (error) throw error;
          this.revision = data;
          this.queue.shift();
          this.persistQueue();
          this.writeCachedRevision();
          this.notify(this.queue.length ? "saving" : "saved", this.queue.length ? "Saving remaining Cloud changes…" : "Cloud changes saved.");
        } catch (error) {
          const message = this.message(error, "Cloud save failed.");
          if (isSyncConflict(message)) {
            this.revision = await fetchCloudRevision(this.businessId);
            this.writeCachedRevision();
            continue;
          }
          this.notify(navigator.onLine ? "error" : "offline", `${message} Your change remains queued on this device.`);
          break;
        }
      }
    } finally {
      this.running = false;
    }
    if (!this.queue.length && !this.disposed) await this.refresh();
  }

  async refresh() {
    if (this.refreshing || this.running || this.queue.length || this.disposed) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    this.refreshing = true;
    const version = this.mutationVersion;
    this.refreshRequested = false;
    try {
      const { snapshot, revision } = await fetchCloudSnapshot(this.userId, this.businessId, this.role);
      if (this.disposed || version !== this.mutationVersion || this.queue.length) return;
      this.revision = revision;
      this.applySnapshot(snapshot, false);
      this.notify("saved", "Cloud data is up to date.");
    } catch (error) {
      this.notify(navigator.onLine ? "error" : "offline", this.message(error, "Could not refresh Cloud data."));
    } finally {
      this.refreshing = false;
      if (this.refreshRequested && !this.queue.length && !this.disposed) void this.refresh();
    }
  }

  private message(error: unknown, fallback: string) {
    return error instanceof Error ? error.message : typeof error === "object" && error && "message" in error ? String(error.message) : fallback;
  }

  dispose() {
    this.disposed = true;
    if (this.channel) void supabase.removeChannel(this.channel);
    this.channel = null;
    if (typeof window !== "undefined") window.removeEventListener("online", this.handleOnline);
    installPosPersistence(null);
  }
}

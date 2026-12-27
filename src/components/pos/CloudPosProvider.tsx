import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter, useNavigate } from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { restoreLocalPos } from "@/lib/pos-store";
import type { BusinessRole } from "@/lib/cloud-pos-data";
import { CloudPosSession, type CloudSyncNotice } from "@/lib/cloud-pos-sync";

export type CloudBusiness = { id: string; name: string; currency: string; role: BusinessRole };
type CloudPosContextValue = {
  authReady: boolean;
  user: User | null;
  businesses: CloudBusiness[];
  business: CloudBusiness | null;
  connecting: boolean;
  notice: CloudSyncNotice;
  connect: (businessId: string, knownBusinesses?: CloudBusiness[]) => Promise<void>;
  createBusiness: (name: string, importLocal: boolean) => Promise<void>;
  importLocalData: () => Promise<void>;
  refreshBusinesses: () => Promise<void>;
  retrySync: () => Promise<void>;
  signOut: () => Promise<void>;
};

const CloudPosContext = createContext<CloudPosContextValue | null>(null);
const initialNotice: CloudSyncNotice = { status: "saved", message: "", pending: 0 };
const roleRank: Record<BusinessRole, number> = { owner: 0, admin: 1, cashier: 2, barista: 3 };
const activeBusinessKey = (userId: string) => `alanzalon-pos-active-business-${userId}`;

async function listBusinesses(): Promise<CloudBusiness[]> {
  const { data: memberships, error } = await supabase.from("business_members").select("business_id,role").order("created_at", { ascending: true }).limit(100);
  if (error) throw error;
  const ids = [...new Set((memberships ?? []).map((member) => member.business_id))];
  if (!ids.length) return [];
  const { data: businesses, error: businessError } = await supabase.from("businesses").select("id,name,currency").in("id", ids).limit(100);
  if (businessError) throw businessError;
  const byId = new Map<string, CloudBusiness>();
  for (const member of memberships ?? []) {
    const business = businesses?.find((candidate) => candidate.id === member.business_id);
    if (!business) continue;
    const existing = byId.get(business.id);
    if (!existing || roleRank[member.role] < roleRank[existing.role]) {
      byId.set(business.id, { id: business.id, name: business.name, currency: business.currency, role: member.role });
    }
  }
  return [...byId.values()];
}

export function CloudPosProvider({ children, queryClient }: { children: ReactNode; queryClient: QueryClient }) {
  const router = useRouter();
  const navigate = useNavigate();
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [businesses, setBusinesses] = useState<CloudBusiness[]>([]);
  const [business, setBusiness] = useState<CloudBusiness | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [notice, setNotice] = useState<CloudSyncNotice>(initialNotice);
  const session = useRef<CloudPosSession | null>(null);
  const connectionVersion = useRef(0);
  const hadUser = useRef(false);

  useEffect(() => {
    let active = true;
    void supabase.auth.getUser().then(({ data }) => {
      if (!active) return;
      hadUser.current = Boolean(data.user);
      setUser(data.user);
      setAuthReady(true);
    }).catch(() => { if (active) setAuthReady(true); });
    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      hadUser.current = hadUser.current || Boolean(nextSession?.user);
      setUser(nextSession?.user ?? null);
      setAuthReady(true);
      void router.invalidate();
      if (event !== "SIGNED_OUT") void queryClient.invalidateQueries();
    });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, [queryClient, router]);

  const connect = useCallback(async (businessId: string, knownBusinesses?: CloudBusiness[]) => {
    if (!user) throw new Error("Sign in before connecting a Cloud business.");
    const selected = (knownBusinesses ?? businesses).find((candidate) => candidate.id === businessId);
    if (!selected) throw new Error("You do not have access to that business.");
    const version = ++connectionVersion.current;
    session.current?.dispose();
    session.current = null;
    setConnecting(true);
    setBusiness(null);
    setNotice({ status: "loading", message: "Loading Cloud business…", pending: 0 });
    try {
      const nextSession = new CloudPosSession({
        userId: user.id,
        businessId: selected.id,
        role: selected.role,
        onNotice: (nextNotice) => { if (version === connectionVersion.current) setNotice(nextNotice); },
      });
      await nextSession.initialize();
      if (version !== connectionVersion.current) { nextSession.dispose(); return; }
      session.current = nextSession;
      setBusiness(selected);
      localStorage.setItem(activeBusinessKey(user.id), selected.id);
    } catch (error) {
      setNotice({ status: "error", message: error instanceof Error ? error.message : "Could not open the Cloud business.", pending: 0 });
      throw error;
    } finally {
      if (version === connectionVersion.current) setConnecting(false);
    }
  }, [businesses, user]);

  useEffect(() => {
    if (!authReady) return;
    const version = ++connectionVersion.current;
    session.current?.dispose();
    session.current = null;
    setBusiness(null);
    setBusinesses([]);
    setNotice(initialNotice);
    if (!user) {
      setConnecting(false);
      if (hadUser.current) { restoreLocalPos(); hadUser.current = false; }
      return;
    }
    hadUser.current = true;
    let cancelled = false;
    setConnecting(true);
    void listBusinesses().then(async (list) => {
      if (cancelled || version !== connectionVersion.current) return;
      setBusinesses(list);
      const savedId = localStorage.getItem(activeBusinessKey(user.id));
      const selected = list.find((candidate) => candidate.id === savedId) ?? list[0];
      if (!selected) return;
      const nextSession = new CloudPosSession({
        userId: user.id,
        businessId: selected.id,
        role: selected.role,
        onNotice: (nextNotice) => { if (!cancelled && version === connectionVersion.current) setNotice(nextNotice); },
      });
      await nextSession.initialize();
      if (cancelled || version !== connectionVersion.current) { nextSession.dispose(); return; }
      session.current = nextSession;
      setBusiness(selected);
    }).catch((error) => {
      if (!cancelled) setNotice({ status: "error", message: error instanceof Error ? error.message : "Could not load Cloud businesses.", pending: 0 });
    }).finally(() => { if (!cancelled && version === connectionVersion.current) setConnecting(false); });
    return () => { cancelled = true; };
  }, [authReady, user]);

  const refreshBusinesses = useCallback(async () => {
    const list = await listBusinesses();
    setBusinesses(list);
  }, []);

  const createBusiness = useCallback(async (name: string, importLocal: boolean) => {
    const cleanName = name.trim();
    if (!cleanName) throw new Error("Enter a business name.");
    const { data, error } = await supabase.rpc("create_business", { _name: cleanName });
    if (error) throw error;
    const list = await listBusinesses();
    setBusinesses(list);
    await connect(data, list);
    if (importLocal) await session.current?.importLocalData();
    await refreshBusinesses();
  }, [connect, refreshBusinesses]);

  const importLocalData = useCallback(async () => {
    if (!session.current) throw new Error("Open an empty Cloud business first.");
    await session.current.importLocalData();
  }, []);

  const retrySync = useCallback(async () => {
    if (session.current) await session.current.flush();
    else if (user && businesses.length) {
      const savedId = localStorage.getItem(activeBusinessKey(user.id));
      await connect(savedId && businesses.some((candidate) => candidate.id === savedId) ? savedId : businesses[0]?.id ?? "");
    }
  }, [businesses, connect, user]);

  const signOut = useCallback(async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    ++connectionVersion.current;
    session.current?.dispose();
    session.current = null;
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    restoreLocalPos();
    hadUser.current = false;
    setUser(null);
    setBusiness(null);
    setBusinesses([]);
    setNotice(initialNotice);
    await navigate({ to: "/login", replace: true });
  }, [navigate, queryClient]);

  return <CloudPosContext.Provider value={{
    authReady, user, businesses, business, connecting, notice,
    connect, createBusiness, importLocalData, refreshBusinesses, retrySync, signOut,
  }}>{children}</CloudPosContext.Provider>;
}

export function useCloudPos() {
  const context = useContext(CloudPosContext);
  if (!context) throw new Error("useCloudPos must be used inside CloudPosProvider");
  return context;
}

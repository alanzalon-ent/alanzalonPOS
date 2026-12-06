import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Definition regression checks, not a substitute for authenticated live RLS tests.
const foundation = readFileSync("drizzle/migrations/0000_pos_foundation.sql", "utf8");
const guards = readFileSync("drizzle/migrations/0001_pos_tenant_reference_guards.sql", "utf8");
const linkGuard = readFileSync("drizzle/migrations/0002_allow_barista_status_without_shift_access.sql", "utf8");
const tables = ["businesses", "business_members", "pos_settings", "products", "shifts", "cash_drawer_movements", "orders"];

describe("database foundation security definitions", () => {
  it("enables row security on every POS table without anonymous table access", () => {
    for (const table of tables) {
      expect(foundation).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
    }
    expect(foundation).not.toMatch(/GRANT\s+(?:SELECT|ALL|INSERT|UPDATE|DELETE)[^;]+TO\s+anon/i);
    expect(foundation).not.toMatch(/CREATE POLICY[^;]+USING\s*\(true\)/i);
  });

  it("scopes role lookup to authenticated membership and protects bootstrap ownership", () => {
    expect(foundation).toContain("WHERE user_id = auth.uid() AND role = ANY(_roles)");
    expect(foundation).toContain("VALUES (_id, auth.uid(), 'owner')");
    expect(foundation).toContain("REVOKE EXECUTE ON FUNCTION public.create_business(text) FROM public, anon");
    expect(guards).toContain("IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'");
  });

  it("rejects cross-business shift links on both orders and cash movements", () => {
    expect(linkGuard).toContain("WHERE id = NEW.shift_id AND business_id = NEW.business_id");
    expect(linkGuard).toContain("IF TG_OP = 'INSERT' OR NEW.shift_id IS DISTINCT FROM OLD.shift_id THEN");
    for (const table of ["orders", "cash_drawer_movements"]) {
      expect(guards).toContain(`BEFORE INSERT OR UPDATE ON public.${table} FOR EACH ROW EXECUTE FUNCTION public.guard_pos_tenant_links()`);
    }
  });

  it("limits barista edits to preparation status instead of financial data", () => {
    expect(guards).toContain("role IN ('owner','admin','cashier')");
    expect(guards).toContain("(to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status')");
    expect(guards).toContain("BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.guard_barista_order_update()");
  });
});
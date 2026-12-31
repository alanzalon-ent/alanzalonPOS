import { describe, expect, it } from "vitest";
import { parseStationSession } from "./station-session";

const valid = {
  businessId: "biz-1",
  storeName: "Reminder Coffee Shop",
  host: "192.168.1.50",
  port: 8787,
  code: "123456",
  device: "station:bar",
};

describe("parseStationSession", () => {
  it("accepts a saved station session", () => {
    expect(parseStationSession(JSON.stringify(valid))).toEqual(valid);
  });

  it("accepts the Customer display", () => {
    expect(parseStationSession(JSON.stringify({ ...valid, device: "customer" }))?.device)
      .toBe("customer");
  });

  it("rejects Cashier — a station session is never the main device", () => {
    expect(parseStationSession(JSON.stringify({ ...valid, device: "cashier" }))).toBeNull();
  });

  it("rejects a bad pairing code or endpoint", () => {
    expect(parseStationSession(JSON.stringify({ ...valid, code: "12345" }))).toBeNull();
    expect(parseStationSession(JSON.stringify({ ...valid, host: "not a host" }))).toBeNull();
    expect(parseStationSession(JSON.stringify({ ...valid, port: 99999 }))).toBeNull();
  });

  it("rejects missing business or broken JSON", () => {
    expect(parseStationSession(JSON.stringify({ ...valid, businessId: "" }))).toBeNull();
    expect(parseStationSession("{nope")).toBeNull();
    expect(parseStationSession(null)).toBeNull();
  });
});

import { fetchLocalSnapshot, LocalConnectError } from "./local-transport";
import { afterEach, vi } from "vitest";

describe("fetchLocalSnapshot (Connect as Station bootstrap)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends only the pairing code and learns the business from the snapshot", async () => {
    const snapshot = { v: 1, businessId: "biz-1", products: [], orders: [] };
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ seq: 3, snapshot }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await fetchLocalSnapshot({ host: "192.168.1.50", port: 8787 }, "123456");
    expect(result.businessId).toBe("biz-1");
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(init.headers["X-Alanzalon-Token"]).toBe("123456");
    expect(init.headers["X-Alanzalon-Business"]).toBeUndefined();
  });

  it("maps 401 to badCode and network failure to unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 401, json: async () => ({}) })));
    await expect(fetchLocalSnapshot({ host: "192.168.1.50", port: 8787 }, "000000"))
      .rejects.toMatchObject({ kind: "badCode" });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    await expect(fetchLocalSnapshot({ host: "192.168.1.50", port: 8787 }, "123456"))
      .rejects.toBeInstanceOf(LocalConnectError);
  });
});

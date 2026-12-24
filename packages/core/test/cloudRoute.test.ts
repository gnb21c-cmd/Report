/* 보고 자료 클라우드 길 — 서버 먼저, 안 되면 Firebase (2026-12-24 서버 우선 단계 3) */
import { describe, expect, it } from "vitest";
import { cloudFetcher, firebaseOnly, serverUrl, SERVER_DOWN_MS } from "../src/cloudRoute";

const G = "https://firestore.googleapis.com/v1/projects/p/databases/(default)/documents/boards/b/reports/2026-12-24?key=k";
const S = "https://gw.example/cloud/v1/projects/p/databases/(default)/documents/boards/b/reports/2026-12-24?key=k";

function fake(answer: (url: string) => number | "net" | "hang") {
  const calls: string[] = [];
  const f = async (url: string, init?: RequestInit) => {
    calls.push(url);
    const a = answer(url);
    if (a === "net") throw new TypeError("Failed to fetch");
    if (a === "hang")
      return new Promise<Response>((_, rej) => init?.signal?.addEventListener("abort", () => rej(new Error("abort"))));
    return new Response("{}", { status: a });
  };
  return { f, calls };
}

describe("serverUrl", () => {
  it("firestore 주소만 서버 주소로 · 서버가 비면 null", () => {
    expect(serverUrl(G, "https://gw.example/")).toBe(S);
    expect(serverUrl(G, "")).toBeNull();
    expect(serverUrl(G, null)).toBeNull();
    expect(serverUrl("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=k", "https://gw.example")).toBeNull();
    expect(serverUrl("https://firestore.googleapis.com/v1/projects/p/databases/(default)/documents:batchGet?key=k", "https://gw.example")).toBe(
      "https://gw.example/cloud/v1/projects/p/databases/(default)/documents:batchGet?key=k",
    );
  });
});

describe("cloudFetcher", () => {
  it("서버 주소가 비어 있으면 지금과 똑같이 Firebase 만", async () => {
    const { f, calls } = fake(() => 200);
    const c = cloudFetcher({ fetch: f });
    await c(G);
    expect(calls).toEqual([G]);
    expect(c.way()).toBe("firebase");
  });

  it("서버가 답하면 서버 — 404 · 403 도 서버 답을 믿음 (Firebase 로 안 감)", async () => {
    for (const st of [200, 404, 403]) {
      const { f, calls } = fake(() => st);
      const c = cloudFetcher({ server: "https://gw.example", fetch: f });
      const res = await c(G);
      expect(res.status).toBe(st);
      expect(calls).toEqual([S]);
      expect(c.way()).toBe("server");
    }
  });

  it("서버 5xx · 인터넷 끊김 · 시간 넘김이면 Firebase, 2분 동안은 바로 Firebase, 그 뒤 다시 서버", async () => {
    let t = 1_000;
    for (const bad of [503, "net", "hang"] as const) {
      let serverBad = true;
      const { f, calls } = fake((u) => (u.startsWith("https://gw.example") ? (serverBad ? bad : 200) : 200));
      const c = cloudFetcher({ server: "https://gw.example", fetch: f, now: () => t, timeoutMs: 20 });
      expect((await c(G)).status).toBe(200);
      expect(calls).toEqual([S, G]);
      expect(c.way()).toBe("firebase");
      t += SERVER_DOWN_MS - 1;
      await c(G);
      expect(calls).toEqual([S, G, G]); // 2분 안 — 서버를 기다리지 않음
      t += 2;
      serverBad = false;
      await c(G);
      expect(calls).toEqual([S, G, G, S]); // 2분 지나 다시 서버
      expect(c.way()).toBe("server");
    }
  });

  it("쓰기도 같은 길 — 요청 내용 그대로 넘김", async () => {
    const seen: { url: string; body: unknown; method?: string }[] = [];
    const f = async (url: string, init?: RequestInit) => {
      seen.push({ url, body: init?.body, method: init?.method });
      return new Response("{}", { status: url.startsWith("https://gw.example") ? 502 : 200 });
    };
    const c = cloudFetcher({ server: "https://gw.example", fetch: f });
    await c(G, { method: "PATCH", body: '{"fields":{}}' });
    expect(seen.map((x) => x.method)).toEqual(["PATCH", "PATCH"]);
    expect(seen.map((x) => x.body)).toEqual(['{"fields":{}}', '{"fields":{}}']);
  });
});

describe("데스크 문서는 단계 6 전까지 Firebase 에서 (서버 사본이 늦을 수 있음)", () => {
  const root = "https://firestore.googleapis.com/v1/projects/p/databases/(default)/documents";
  it("deskLive · deskStats · deskSync · deskVisits · surveyInbox 는 서버로 안 보냄", () => {
    for (const u of [`${root}/boards/b/deskLive/now?key=k`, `${root}/boards/b/deskStats/event-2026-12-24?key=k`, `${root}/boards/b/deskStats?pageSize=300&key=k`, `${root}/boards/b/deskSync/pos`, `${root}/boards/b/surveyInbox?pageSize=300&key=k`]) {
      expect(firebaseOnly(u)).toBe(true);
      expect(serverUrl(u, "https://gw.example")).toBeNull();
    }
    const body = JSON.stringify({ documents: ["projects/p/databases/(default)/documents/boards/b/deskStats/event-2026-12-24"] });
    expect(serverUrl(`${root}:batchGet?key=k`, "https://gw.example", body)).toBeNull();
  });
  it("보고 · 계획 · 확정 · 마감 전 · 날씨 · 설정은 서버로", () => {
    for (const c of ["reports/2026-12-24", "orders/2026-12-27", "live/2026-12-24", "weather/2026-12-24", "settings/main", "config/naverAsk"]) {
      expect(serverUrl(`${root}/boards/b/${c}`, "https://gw.example")).toBe(`https://gw.example/cloud/v1/projects/p/databases/(default)/documents/boards/b/${c}`);
    }
    expect(serverUrl(`${root}/boards/b:runQuery`, "https://gw.example")).not.toBeNull();
    const body = JSON.stringify({ documents: ["projects/p/databases/(default)/documents/boards/b/reports/2026-12-24"] });
    expect(serverUrl(`${root}:batchGet`, "https://gw.example", body)).not.toBeNull();
    // 이름이 비슷해도 다른 모음은 서버로 (deskLiveX 같은 것)
    expect(serverUrl(`${root}/boards/b/deskLiveX/now`, "https://gw.example")).not.toBeNull();
  });
});

describe("빵 계획 · 태블릿 사본은 단계 4 전까지 Firebase 에서 (GitHub 예약이 Firebase 에 바로 씀)", () => {
  const root = "https://firestore.googleapis.com/v1/projects/p/databases/(default)/documents";
  it("plans · floor/{키}/days 는 Firebase, floor 의 work · fails 는 서버", () => {
    expect(serverUrl(`${root}/boards/b/plans/2026-12-27`, "https://gw.example")).toBeNull();
    expect(serverUrl(`${root}/floor/k123/days/2026-12-27`, "https://gw.example")).toBeNull();
    expect(serverUrl(`${root}/floor/k123/work/now`, "https://gw.example")).not.toBeNull();
    expect(serverUrl(`${root}/floor/k123/fails/2026-12-24`, "https://gw.example")).not.toBeNull();
  });
  it("서버 주소가 들어가 있음 (2026-12-24 켬)", async () => {
    const { REPORT_SERVER } = await import("../src/cloudRoute");
    expect(REPORT_SERVER).toMatch(/^https:\/\/gw\./);
  });
});

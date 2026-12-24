/* ============================================================
   작업지시 자료 — 클라우드(Firebase) 의 plans/{날짜} (16시 계획) · orders/{날짜} (매니저 확정)
   - D(매니저): 이메일 · 비밀번호 로그인 → senders 명단의 매장 열쇠로 읽고 씀
   - D-1(현장 태블릿): 주소 /d1/<열쇠>/ 의 열쇠로 읽기만 (로그인 없음)
   - 체험판: 가짜 실적으로 계획을 바로 세고, 확정은 이 브라우저에만 저장
   ============================================================ */
import { addDays, asFailInbox, cloudFetcher, REPORT_SERVER, asOrder, asPlan, BINARY_FROM, Board, hitReport, DEFAULT_LEARNED, emptyOrder, failInboxPut, floorCopy, withInbox, type FailInbox, validFloorKey, FINAL_LEAD, makeFinal, makeWeek, nowKst, sampleUntilYesterday, weekday, WEEK_PLAN_WEEKDAY, isEventDonkatsu, workSummary, type DayReport, type OrderDoc, type OrderLine, type PlanDoc, type WeatherMap, type WorkDoc, type WorkEventDoc } from "@report/core";

export type Kind = "provisional" | "final";
/** 저장 종류 — 잠정 · 최종 확정 + 생산한 날 기입: 폐기(생산실패 — 상품성이 떨어져 버린 수량, 2026-11-04) · 추가(작업지시보다 더 구운 수량, 2026-12-13 사장님) */
export type SaveKind = Kind | "fail" | "extra";

export interface Api {
  kind: "cloud" | "demo";
  plan(date: string): Promise<PlanDoc | null>;
  order(date: string): Promise<OrderDoc | null>;
  /** 현장 태블릿 키 번호 (매니저만 — 아직 안 정했으면 "") */
  floorKey?(): Promise<string>;
  /** 태블릿 키 번호 정하기 · 바꾸기 (바꾸면 예전 주소는 막힘) — 운영자(senders 문서에 admin: true)만 */
  setFloorKey?(k: string): Promise<string>;
  /** 운영자인지 (키 번호를 바꿀 수 있는지) */
  isAdmin?(): Promise<boolean>;
  /** 그날 카페 실적 (빵 판매 · 50% 할인) — 매출 금액은 화면에 쓰지 않음 */
  report(date: string): Promise<DayReport | null>;
  /** 빵 몇 개를 잠정(provisional) 또는 최종(final) 확정 · 생산 실패(fail) · 추가 생산(extra) 수량 — 있던 줄에 더해 씀 */
  confirm(date: string, kind: SaveKind, lines: Record<string, number>, by: string): Promise<OrderDoc>;
  /** 현장 명령서에서 생산실패 수량 적기 (현장 태블릿 · 근무자 화면 — 현장 기입함, 2026-11-04 사장님) → 그날 확정(기입함과 합친 것) */
  saveFail?(date: string, name: string, qty: number): Promise<OrderDoc | null>;
}

const env = { apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined, projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined };
const docs = () => `https://firestore.googleapis.com/v1/projects/${env.projectId}/databases/(default)/documents`;

export class CloudError extends Error {
  constructor(
    msg: string,
    readonly status = 0,
  ) {
    super(msg);
  }
}

/** 클라우드 요청 — 서버(그룹웨어) 먼저, 안 되면 Firebase (2026-12-24 서버 우선 단계 3 · core cloudRoute.ts). 로그인 주소는 그대로, 서버 주소가 비면 지금과 같이 Firebase 만 */
const cloud = cloudFetcher({ server: import.meta.env.VITE_REPORT_SERVER || REPORT_SERVER });
/** 화면 띠가 클라우드 길 상태(서버 · 멈춤 · 서버 모드)를 보려고 — main.tsx CloudNotice */
export const cloudLink = cloud;

async function http(url: string, init: RequestInit = {}): Promise<any> {
  let res: Response;
  try {
    res = await cloud(url, init);
  } catch {
    throw new CloudError("인터넷에 연결하지 못했습니다. 연결을 확인하고 다시 해 주세요.");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const raw = String(body?.error?.message || res.status);
    if (/INVALID_PASSWORD|INVALID_LOGIN_CREDENTIALS|EMAIL_NOT_FOUND/.test(raw)) throw new CloudError("이메일이나 비밀번호가 맞지 않습니다.", 401);
    if (/TOKEN_EXPIRED|INVALID_REFRESH_TOKEN|USER_NOT_FOUND|USER_DISABLED/.test(raw) || res.status === 401) throw new CloudError("다시 로그인해 주세요.", 401);
    if (res.status === 403) throw new CloudError("이 계정으로는 확정할 수 없습니다 — Firebase senders 명단을 확인해 주세요.", 403);
    if (res.status === 404) throw new CloudError("없음", 404);
    throw new CloudError(`클라우드 오류 (${raw.slice(0, 100)})`, res.status);
  }
  return body;
}

/* ---------- 매니저 로그인 (입력 화면 A 와 같은 방식) ---------- */
const SESSION = "bakery.session";
interface Session {
  email: string;
  name: string;
  refresh: string;
  board: string;
}
let token: { id: string; until: number } | null = null;

export function session(): Session | null {
  try {
    return JSON.parse(localStorage.getItem(SESSION) || "null");
  } catch {
    return null;
  }
}
function saveSession(s: Session | null) {
  try {
    if (s) localStorage.setItem(SESSION, JSON.stringify(s));
    else localStorage.removeItem(SESSION);
  } catch {
    /* 이번만 */
  }
}

export async function login(email: string, password: string, name: string): Promise<void> {
  const r = await http(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${env.apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: email.trim(), password, returnSecureToken: true }),
  });
  token = { id: r.idToken, until: Date.now() + 3300_000 };
  const em = String(r.email || email).trim().toLowerCase();
  let board = "";
  try {
    const doc = await http(`${docs()}/senders/${encodeURIComponent(em)}`, { headers: { Authorization: `Bearer ${r.idToken}` } });
    board = String(doc.fields?.board?.stringValue || "");
  } catch (e) {
    if ((e as CloudError).status === 404) throw new CloudError("이 계정이 명단(senders)에 없습니다 — Firebase 콘솔에서 senders 문서를 만들어 주세요.", 403);
    throw e;
  }
  if (!board) throw new CloudError("senders 문서에 매장 열쇠(board)가 없습니다.", 403);
  saveSession({ email: em, name: name.trim() || em.split("@")[0], refresh: r.refreshToken, board });
}

export function logout() {
  token = null;
  saveSession(null);
}

async function idToken(): Promise<string> {
  const s = session();
  if (!s) throw new CloudError("로그인해 주세요.", 401);
  if (token && Date.now() < token.until) return token.id;
  const r = await http(`https://securetoken.googleapis.com/v1/token?key=${env.apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(s.refresh)}`,
  });
  token = { id: r.id_token, until: Date.now() + 3300_000 };
  if (r.refresh_token && r.refresh_token !== s.refresh) saveSession({ ...s, refresh: r.refresh_token });
  return token.id;
}

/** 현장 태블릿 주소 뒤 키 번호 (매장 열쇠가 아니라 태블릿 전용 — 직원이 매출 보고를 열 수 없게) */
export function tabletKey(): string | null {
  const m = location.pathname.match(/\/d1\/([A-Za-z0-9_-]{4,64})/);
  return m ? m[1] : null;
}
export const tabletUrl = (floor: string) => `${location.origin}/d1/${floor}/`;

/** 근무자 화면 주소 뒤 키 번호 (2026-10-22 — 현장 태블릿과 같은 키, 수량만 복사본) */
export function workerKey(): string | null {
  const m = location.pathname.match(/\/w\/([A-Za-z0-9_-]{4,64})/);
  return m ? m[1] : null;
}
export const workerUrl = (floor: string) => `${location.origin}/w/${floor}/`;

/** 근무자 화면 — floor/{키}/work/now (섹터 숫자) · event (재방문 이벤트 예정 수)만 읽음 (로그인 없음) */
export interface WorkApi {
  now(): Promise<WorkDoc | null>;
  event(): Promise<WorkEventDoc | null>;
}
export function workApi(fk: string): WorkApi {
  const get = async <T,>(doc: "now" | "event"): Promise<T | null> => {
    try {
      const d = await http(`${docs()}/floor/${fk}/work/${doc}?key=${env.apiKey}`);
      return JSON.parse(d.fields?.json?.stringValue || "null") as T | null;
    } catch (e) {
      if ((e as CloudError).status === 404) return null;
      if ((e as CloudError).status === 403) throw new CloudError("이 주소는 더 이상 쓰지 않습니다 — 매장에 새로 붙인 QR 을 찍어 주세요.", 403);
      throw e;
    }
  };
  return { now: () => get<WorkDoc>("now"), event: () => get<WorkEventDoc>("event") };
}


async function readJson<T>(board: string, coll: string, date: string, auth: boolean): Promise<T | null> {
  try {
    const headers: Record<string, string> = auth ? { Authorization: `Bearer ${await idToken()}` } : {};
    const doc = await http(`${docs()}/boards/${board}/${coll}/${date}${auth ? "" : `?key=${env.apiKey}`}`, { headers });
    const j = doc.fields?.json?.stringValue;
    return j ? (JSON.parse(j) as T) : null;
  } catch (e) {
    if ((e as CloudError).status === 404) return null;
    throw e;
  }
}

export function cloudApi(board: string, auth: boolean): Api {
  return {
    kind: "cloud",
    plan: async (date) => asPlan(await readJson<PlanDoc>(board, "plans", date, auth)),
    // 오늘까지는 현장 생산실패 기입함도 같이 (현장에서 적은 것을 수집이 옮기기 전에도 매니저 앱에 바로)
    async order(date) {
      const o = asOrder(await readJson<OrderDoc>(board, "orders", date, auth));
      if (!auth || date > nowKst().date) return o;
      const fk = await this.floorKey!().catch(() => "");
      return fk ? withInbox(o, await readInbox(fk, date).catch(() => null), date) : o;
    },
    async report(date) {
      try {
        const headers: Record<string, string> = auth ? { Authorization: `Bearer ${await idToken()}` } : {};
        const doc = await http(`${docs()}/boards/${board}/reports/${date}${auth ? "" : `?key=${env.apiKey}`}`, { headers });
        const v = doc.fields?.cafe?.stringValue;
        const cafe = v ? JSON.parse(v).p : null;
        return cafe ? { date, cafe } : null;
      } catch (e) {
        if ((e as CloudError).status === 404) return null;
        throw e;
      }
    },
    async confirm(date, kind, lines, by) {
      const doc = asOrder(await readJson<OrderDoc>(board, "orders", date, true)) || emptyOrder(date);
      doc[kind] = put(doc[kind] || {}, lines, by);
      await patchJson(`${docs()}/boards/${board}/orders/${date}`, date, doc);
      // 현장 태블릿 복사본도 (수량 · 상태만, 태블릿 키를 정한 뒤부터)
      const fk = await this.floorKey!();
      if (fk) {
        const plan = asPlan(await readJson<PlanDoc>(board, "plans", date, true));
        await patchJson(`${docs()}/floor/${fk}/days/${date}`, date, floorCopy(plan, doc));
      }
      return doc;
    },
    async isAdmin() {
      const s = session();
      if (!s) return false;
      try {
        const doc = await http(`${docs()}/senders/${encodeURIComponent(s.email)}`, { headers: { Authorization: `Bearer ${await idToken()}` } });
        return doc.fields?.admin?.booleanValue === true;
      } catch {
        return false;
      }
    },
    async floorKey() {
      if (floorCache) return floorCache;
      try {
        const doc = await http(`${docs()}/boards/${board}/config/floor`, { headers: { Authorization: `Bearer ${await idToken()}` } });
        floorCache = String(doc.fields?.key?.stringValue || "");
      } catch (e) {
        if ((e as CloudError).status !== 404) throw e;
      }
      return floorCache;
    },
    async setFloorKey(k) {
      if (!validFloorKey(k)) throw new CloudError("키 번호는 숫자 4 ~ 12자리로 적어 주세요.");
      if (!(await this.isAdmin!())) throw new CloudError("키 번호는 운영자 계정만 바꿀 수 있습니다.", 403);
      const old = await this.floorKey!();
      if (old === k) return k;
      const auth = { Authorization: `Bearer ${await idToken()}` };
      const now = new Date().toISOString();
      const fields = { board: { stringValue: board }, at: { timestampValue: now }, active: { booleanValue: true } };
      // 새 번호 — 처음 쓰는 번호면 만들고, 예전에 이 매장이 쓰던 번호면 다시 켬. 다른 곳 번호면 막힘
      try {
        await http(`${docs()}/floor?documentId=${k}`, { method: "POST", headers: { "Content-Type": "application/json", ...auth }, body: JSON.stringify({ fields }) });
      } catch (e) {
        if ((e as CloudError).status !== 409) throw e;
        try {
          await http(`${docs()}/floor/${k}`, { method: "PATCH", headers: { "Content-Type": "application/json", ...auth }, body: JSON.stringify({ fields }) });
        } catch {
          throw new CloudError("이미 다른 곳에서 쓰는 번호이거나, 운영자 권한이 아직 규칙에 없습니다. 다른 번호로 해 보거나 운영자 설정을 확인해 주세요.");
        }
      }
      // 이미 있는 계획 · 확정을 새 주소로 옮겨 둠 (어제 ~ 열흘 뒤)
      const today = nowKst().date;
      for (let i = -1; i <= 10; i++) {
        const d = addDays(today, i);
        const [p, o] = await Promise.all([readJson<PlanDoc>(board, "plans", d, true), readJson<OrderDoc>(board, "orders", d, true)]);
        const plan = asPlan(p);
        const order = asOrder(o);
        if (plan || order) await patchJson(`${docs()}/floor/${k}/days/${d}`, d, floorCopy(plan, order));
      }
      // 현장에서 적은 생산실패(어제 · 오늘)도 새 번호 기입함으로
      if (old) {
        for (const d of [addDays(today, -1), today]) {
          const inbox = await readInbox(old, d).catch(() => null);
          if (inbox && Object.keys(inbox.lines).length) await writeInbox(k, inbox).catch(() => {});
        }
      }
      await http(`${docs()}/boards/${board}/config/floor`, { method: "PATCH", headers: { "Content-Type": "application/json", ...auth }, body: JSON.stringify({ fields: { key: { stringValue: k }, at: { timestampValue: now } } }) });
      floorCache = k;
      // 예전 번호는 끔 → 예전 주소로는 더 못 봄
      if (old) {
        await http(`${docs()}/floor/${old}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", ...auth },
          body: JSON.stringify({ fields: { board: { stringValue: board }, at: { timestampValue: now }, active: { booleanValue: false } } }),
        }).catch(() => {});
      }
      return k;
    },
  };
}
let floorCache = "";

/** { date, at, json } 문서 쓰기 */
async function patchJson(url: string, date: string, json: unknown) {
  await http(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await idToken()}` },
    body: JSON.stringify({ fields: { date: { stringValue: date }, at: { timestampValue: new Date().toISOString() }, json: { stringValue: JSON.stringify(json) } } }),
  });
}

/** 현장 생산실패 기입함 읽기 — floor/{키}/fails/{날짜} (키가 살아 있으면 누구나 읽음 · 없으면 null)
    막히면(보안 규칙을 콘솔에 아직 안 붙였을 때 등) 없는 것으로 — 생산 명령서는 그대로 열리게 */
async function readInbox(fk: string, date: string): Promise<FailInbox | null> {
  try {
    const doc = await http(`${docs()}/floor/${fk}/fails/${date}?key=${env.apiKey}`);
    return asFailInbox(JSON.parse(doc.fields?.json?.stringValue || "null"), date);
  } catch (e) {
    const st = (e as CloudError).status;
    if (st === 404 || st === 403) return null;
    throw e;
  }
}
/** 현장 생산실패 기입함 쓰기 (로그인 없음 — 보안 규칙: 키가 살아 있고 그날 ~ 다음 날 · 빵 이름 · 개수 · 시각만) */
async function writeInbox(fk: string, inbox: FailInbox): Promise<void> {
  try {
    await http(`${docs()}/floor/${fk}/fails/${inbox.date}?key=${env.apiKey}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fields: { date: { stringValue: inbox.date }, at: { stringValue: new Date().toISOString() }, json: { stringValue: JSON.stringify(inbox) } } }),
    });
  } catch (e) {
    if ((e as CloudError).status === 403) throw new CloudError("저장하지 못했습니다 — 생산한 날과 다음 날까지만 적을 수 있습니다 (주소가 바뀌었으면 새 QR 을 찍어 주세요).", 403);
    throw e;
  }
}

/** 현장 태블릿 — 태블릿 열쇠로 floor/{열쇠}/days/{날짜} 복사본만 읽음 (로그인 없음) */
export function floorApi(fk: string): Api {
  const day = async (date: string): Promise<{ plan: PlanDoc | null; order: OrderDoc | null }> => {
    try {
      const doc = await http(`${docs()}/floor/${fk}/days/${date}?key=${env.apiKey}`);
      const j = JSON.parse(doc.fields?.json?.stringValue || "{}");
      return { plan: asPlan(j.plan), order: asOrder(j.order) };
    } catch (e) {
      if ((e as CloudError).status === 404) return { plan: null, order: null };
      if ((e as CloudError).status === 403) throw new CloudError("이 주소는 더 이상 쓰지 않습니다 — 매장에 새로 붙인 QR 을 찍어 주세요.", 403);
      throw e;
    }
  };
  // 오늘까지는 현장 기입함도 같이 (늦게 적은 쪽 — 수집이 확정 문서로 옮기기 전에도 바로 보이게)
  const order = async (date: string) => {
    const o = (await day(date)).order;
    // 기입함을 못 읽어도(인터넷 · 규칙) 명령서는 그대로
    return date <= nowKst().date ? withInbox(o, await readInbox(fk, date).catch(() => null), date) : o;
  };
  return {
    kind: "cloud",
    plan: async (date) => (await day(date)).plan,
    order,
    report: async () => null,
    confirm: async () => {
      throw new CloudError("현장 태블릿에서는 확정할 수 없습니다.");
    },
    // 생산한 작업자가 바로 적음 — 기입함을 새로 읽어 그 빵만 더해 씀 (다른 빵 줄은 그대로)
    async saveFail(date, name, qty) {
      const next = failInboxPut(await readInbox(fk, date), date, name, qty, new Date().toISOString());
      await writeInbox(fk, next);
      return withInbox((await day(date)).order, next, date);
    },
  };
}

/** 확정 줄 더하기 */
function put(old: Record<string, OrderLine>, lines: Record<string, number>, by: string): Record<string, OrderLine> {
  const at = new Date().toISOString();
  const out = { ...old };
  for (const [name, qty] of Object.entries(lines)) out[name] = { qty: Math.max(0, Math.round(Number(qty) || 0)), by, at };
  return out;
}

/* ---------- 체험판 ---------- */
let demoFloor = "";
export function demoApi(): Api {
  const today = nowKst().date;
  const board = new Board(sampleUntilYesterday(today));
  const plans = new Map<string, PlanDoc>();
  const orders = new Map<string, OrderDoc>();
  const KEY = "bakery.demo.orders.v2";
  const INBOX = "bakery.demo.fails.v1";
  const inboxes = new Map<string, FailInbox>();
  try {
    for (const [d, x] of Object.entries(JSON.parse(localStorage.getItem(INBOX) || "{}"))) {
      const b = asFailInbox(x, d);
      if (b) inboxes.set(d, b);
    }
  } catch {
    /* 처음 */
  }
  try {
    for (const o of Object.values(JSON.parse(localStorage.getItem(KEY) || "{}"))) {
      const x = asOrder(o);
      if (x) orders.set(x.date, x);
    }
  } catch {
    /* 처음 */
  }
  // 지난 3주 동안 이 방식으로 돌았다고 치고 계획을 미리 세움 (목요일 주간 · 매일 최종, 확정은 안 한 채로 → 자동)
  // 체험판 날씨: 최종안이 나온 가장 늦은 날이 주말이면 비 예보 (비 예보 주말 × 125% · 120% 화면용)
  const rainDay = [...Array(4).keys()].map((k) => addDays(today, k)).reverse().find((d) => [0, 6].includes(weekday(d)));
  const weather: WeatherMap = rainDay ? { [rainDay]: { date: rainDay, key: "rain", label: "비", icon: "🌧️", tempMax: 17, tempMin: 11, rainMm: 8, source: "forecast" } } : {};
  for (const d of [...Array(21).keys()].reverse().map((k) => addDays(today, -k))) {
    const asOf = addDays(d, -1);
    if (weekday(d) === WEEK_PLAN_WEEKDAY) {
      // 반반 규칙부터 — 목요일에 지난 7일 발표 적중률을 다음 주 월요일 문서에 (수집 plan.ts 와 같게)
      const monday = addDays(d, 4);
      const hit = monday >= BINARY_FROM ? hitReport(board, d, (x) => plans.get(x) ?? null) : null;
      // 체험판 기온 — 다음 주 날마다 지어낸 예보 최고 기온 (추운 날 · 보통 날 · 더운 날이 섞이게, 마지막 날은 '기다림')
      const demoMax = [16, 15, 13, 9, 6, 29];
      const temps = Object.fromEntries(demoMax.map((max, i) => [addDays(monday, i), { max, min: max - 8, tmFc: `${d.replace(/-/g, "")}0600` }]));
      for (const w of makeWeek(board, {}, DEFAULT_LEARNED, d, asOf, {}, undefined, undefined, temps)) plans.set(w.date, { ...(plans.get(w.date) || { v: 2, date: w.date }), week: w.week, ...(w.outlook ? { outlook: w.outlook } : {}), ...(w.date === monday && hit ? { hit } : {}) });
    }
    const t = addDays(d, FINAL_LEAD);
    const f = makeFinal(board, weather, DEFAULT_LEARNED, d, asOf, plans.get(t) || null, orders.get(t) || null);
    if (f) plans.set(t, { ...plans.get(t)!, final: f });
  }
  const save = () => {
    try {
      localStorage.setItem(INBOX, JSON.stringify(Object.fromEntries(inboxes)));
      localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(orders)));
    } catch {
      /* 이번만 */
    }
  };
  return {
    kind: "demo",
    plan: async (date) => plans.get(date) || null,
    order: async (date) => withInbox(orders.get(date) || null, inboxes.get(date) || null, date),
    report: async (date) => board.report(date) || null,
    // 체험판 현장 기입함 — 이 기기에만 (진짜는 floor/{키}/fails)
    async saveFail(date, name, qty) {
      const next = failInboxPut(inboxes.get(date), date, name, qty, new Date().toISOString());
      inboxes.set(date, next);
      save();
      return withInbox(orders.get(date) || null, next, date);
    },
    floorKey: async () => demoFloor,
    isAdmin: async () => true,
    async setFloorKey(k) {
      if (!validFloorKey(k)) throw new CloudError("키 번호는 숫자 4 ~ 12자리로 적어 주세요.");
      return (demoFloor = k);
    },
    async confirm(date, kind, lines, by) {
      const doc = orders.get(date) || emptyOrder(date);
      doc[kind] = put(doc[kind] || {}, lines, by);
      orders.set(date, doc);
      save();
      return doc;
    },
  };
}

/** 체험판 근무자 화면 — 체험 자료로 센 숫자 + 가짜 이벤트 예정 수 */
export function demoWorkApi(): WorkApi {
  const today = nowKst().date;
  const doc: WorkDoc = { v: 1, ...workSummary(new Board(sampleUntilYesterday(addDays(today, 1))), today, new Date().toISOString()) };
  // 체험판 자료에는 [이벤트] 돈까스가 없어 예시 숫자로 (화면 모양 보기용)
  if (!doc.kitchen.items.some((i) => isEventDonkatsu(i.name))) {
    doc.kitchen.donkatsu = { weekday: 12, holiday: 31 };
    doc.kitchen.items.push({ name: "[이벤트] 수제돈까스", today: 5, week: 108, month: 240 });
  }
  const ev: WorkEventDoc = {
    v: 1,
    event: { at: `${today} ${nowKst().time}`, day: today, today: 4, ahead: [1, 2, 3].map((k, i) => ({ date: addDays(today, k), n: [6, 9, 3][i] })) },
  };
  return { now: async () => doc, event: async () => ev };
}

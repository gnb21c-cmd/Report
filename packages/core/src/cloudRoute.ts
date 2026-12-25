/* ============================================================
   보고 자료 클라우드 길 — 서버 먼저, 안 되면 Firebase (사장님 2026-12-24 '서버 우선 · Firebase 비상' 단계 3 — 그룹웨어 docs/SERVER_FIRST.md)
   - 서버(그룹웨어)가 Firestore REST v1 의 '앱이 쓰는 부분'과 같은 모양으로
     `<서버>/cloud/v1/projects/<프로젝트>/databases/(default)/documents/…` 를 열면,
     앱(b · a · 매니저 앱 D · 태블릿 D-1 · 근무자 화면)의 firestore.googleapis.com 요청을 그 주소로 먼저 보냄
   - 서버가 답하지 않거나(인터넷 · 시간 넘김) 5xx 면 원래 Firebase 로 — 404(없는 문서) · 403(권한) 같은 서버의 답은 그대로 믿음
   - 서버가 한 번 안 되면 2분 동안은 바로 Firebase (화면이 매번 기다리지 않게), 그 뒤 다시 서버
   - 로그인(identitytoolkit) 같은 다른 주소는 건드리지 않음 · GitHub 이 Firebase 에 바로 쓰는 문서(FIREBASE_ONLY)는 단계 4 전까지 Firebase 에서
   - **서버 주소가 비어 있으면 지금과 똑같이 Firebase 만** (서버 길이 열리기 전 · 견주기 전)
   ============================================================ */

export const FIRESTORE_ORIGIN = "https://firestore.googleapis.com";
/** 보고 자료 서버(그룹웨어) 주소 — 앱 빌드 때 VITE_REPORT_SERVER 가 있으면 그것이 이김
 *  2026-12-24 켬: 서버 길 사본 맞추기 · 앱 요청 15가지 서버 대 Firebase 모두 같음 · 교차 출처 허락 확인 뒤
 *  **2027-02-25 주소 옮기는 날 https://gw.alphavision.co.kr 로 바꿈** (astana.co.kr 은 02-26 만료) */
export const REPORT_SERVER = "https://gw.astana.co.kr";
/** 서버를 기다리는 시간 — 넘기면 Firebase 로 */
export const SERVER_TIMEOUT_MS = 5000;
/** 서버가 안 된 뒤 바로 Firebase 로 가는 동안 */
export const SERVER_DOWN_MS = 2 * 60_000;

/** 서버 길이 열려도 **Firebase 에서 읽는 모음** — 아직 Firebase 에 바로 쓰는 곳이 있는 것
 *  서버 사본은 Firebase 에 바로 쓴 것을 낮 10분 · 밤 1시간마다 따라 받아, 서버에서 읽으면 늦을 수 있음
 *  데스크 다섯(deskLive · deskStats · deskSync · deskVisits · surveyInbox)은 2026-12-25 뺌 — 데스크 2.63(12-24 23:4x)이 서버 길로 씀
 *  (서버 카드 '바로 읽는 모음'에 남아 있는 동안은 서버가 그 요청을 Firebase 에 물어 답하므로 먼저 빼도 같은 자료) */
export const FIREBASE_ONLY = ["plans"] as const;
//   plans = 빵 계획 · floor/{키}/days = 현장 태블릿 사본: GitHub 빵 계획 예약이 Firebase 에 바로 씀 → 단계 4(서버가 계획을 셈)가 끝나면 뺌
const ONLY_RE = new RegExp(`/boards/[^/]+/(?:${FIREBASE_ONLY.join("|")})(?:[/?:]|$)|/documents/floor/[^/]+/days(?:[/?:]|$)`);

/** 이 요청은 Firebase 에서만 (데스크 문서 — 주소나 batchGet 문서 이름으로 봄) */
export function firebaseOnly(url: string, body?: unknown): boolean {
  if (ONLY_RE.test(url)) return true;
  return typeof body === "string" && url.includes(":batchGet") && ONLY_RE.test(body);
}

/** firestore.googleapis.com 요청 주소 → 서버 주소 (서버가 없거나 다른 주소 · Firebase 에서만 읽는 문서면 null) */
export function serverUrl(url: string, server: string | null | undefined, body?: unknown): string | null {
  const s = (server || "").trim().replace(/\/+$/, "");
  if (!s || !url.startsWith(FIRESTORE_ORIGIN + "/v1/") || firebaseOnly(url, body)) return null;
  return `${s}/cloud${url.slice(FIRESTORE_ORIGIN.length)}`;
}

export interface CloudFetchOptions {
  server?: string | null;
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  now?: () => number;
  timeoutMs?: number;
  downMs?: number;
  /** 서버 모드를 기억하는 자리 (기본 = 브라우저 localStorage, 없으면 기억 안 함) */
  memory?: ModeMemory;
}

/** 서버 길 모드 — 서버가 답 머리글 X-Cloud-Mode 로 알려 줌 (그룹웨어 docs/SERVER_FIRST.md 7 · 8장) */
export type CloudMode = "off" | "mirror" | "serve" | "master";
const MODES: readonly string[] = ["off", "mirror", "serve", "master"];
/** 마지막으로 본 서버 모드를 이 기기에 기억하는 자리 (앱을 새로 열었는데 서버가 멈춰 있어도 알 수 있게) */
export const CLOUD_MODE_KEY = "av.cloudMode";

export interface CloudState {
  /** 마지막 요청이 간 곳 */
  way: "server" | "firebase";
  /** 서버에 물었는데 답이 없었음 (5xx · 끊김 · 시간 넘김) — 다음에 서버가 답하면 풀림 */
  down: boolean;
  /** 마지막으로 본 서버 모드 (서버가 머리글을 안 주면 null) */
  mode: CloudMode | null;
}

export type CloudFetch = ((url: string, init?: RequestInit) => Promise<Response>) & {
  /** 마지막 요청이 간 곳 */
  way(): "server" | "firebase";
  state(): CloudState;
  /** 상태가 바뀔 때마다 부름 — 돌려준 함수를 부르면 그만 */
  subscribe(cb: () => void): () => void;
};

/** 화면 띠 문구 — 서버가 주인(master)인데 서버가 안 돼 Firebase 로 넘어갔을 때만 (그 밖에는 Firebase 도 지금 자료라 띠 없음)
 *  writes = 그 앱에서 자료를 넣음 (a · 매니저 앱) */
export function cloudNotice(st: CloudState, writes = false): string | null {
  if (!st.down || st.mode !== "master") return null;
  return (
    "사무실 서버에 연결되지 않아 비상 사본으로 보는 중입니다 — 어젯밤 마감까지의 자료라 오늘 숫자는 빠져 있을 수 있습니다." +
    (writes ? " 지금 넣는 것은 비상 사본에 저장되고, 서버가 돌아오면 서버로 합쳐집니다." : "")
  );
}

interface ModeMemory {
  get(): string | null;
  set(v: string): void;
}
const browserMemory: ModeMemory = {
  get() {
    try {
      return (globalThis as { localStorage?: Storage }).localStorage?.getItem(CLOUD_MODE_KEY) ?? null;
    } catch {
      return null;
    }
  },
  set(v) {
    try {
      (globalThis as { localStorage?: Storage }).localStorage?.setItem(CLOUD_MODE_KEY, v);
    } catch {
      /* 저장 못 해도 이번 화면에서는 기억 */
    }
  },
};
const asMode = (v: string | null | undefined): CloudMode | null => {
  const m = (v || "").trim().toLowerCase();
  return MODES.includes(m) ? (m as CloudMode) : null;
};

/** fetch 대신 쓰는 것 — 서버 먼저, 안 되면 Firebase */
export function cloudFetcher(opts: CloudFetchOptions = {}): CloudFetch {
  const f = opts.fetch || ((url: string, init?: RequestInit) => fetch(url, init));
  const now = opts.now || (() => Date.now());
  const memory = opts.memory || browserMemory;
  let downUntil = 0;
  let st: CloudState = { way: "firebase", down: false, mode: asMode(memory.get()) };
  const subs = new Set<() => void>();
  const set = (next: Partial<CloudState>) => {
    const n = { ...st, ...next };
    if (n.way === st.way && n.down === st.down && n.mode === st.mode) return;
    if (n.mode && n.mode !== st.mode) memory.set(n.mode);
    st = n;
    for (const cb of [...subs]) {
      try {
        cb();
      } catch {
        /* 화면 쪽 오류는 길에 안 번지게 */
      }
    }
  };
  const go = async (url: string, init?: RequestInit): Promise<Response> => {
    const s = serverUrl(url, opts.server, init?.body);
    if (s && now() >= downUntil) {
      const ctl = typeof AbortController !== "undefined" && !init?.signal ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), opts.timeoutMs ?? SERVER_TIMEOUT_MS) : null;
      try {
        const res = await f(s, ctl ? { ...init, signal: ctl.signal } : init);
        if (res.status < 500) {
          set({ way: "server", down: false, mode: asMode(res.headers?.get?.("x-cloud-mode")) ?? st.mode });
          return res;
        }
      } catch {
        /* 인터넷 · 시간 넘김 → Firebase */
      } finally {
        if (timer) clearTimeout(timer);
      }
      downUntil = now() + (opts.downMs ?? SERVER_DOWN_MS);
      set({ way: "firebase", down: true });
      return f(url, init);
    }
    // 서버가 안 돼 기다리는 2분 동안은 down 그대로 · Firebase 에서만 읽는 문서(FIREBASE_ONLY)는 상태를 안 바꿈
    if (s) set({ way: "firebase" });
    return f(url, init);
  };
  return Object.assign(go, {
    way: () => st.way,
    state: () => st,
    subscribe(cb: () => void) {
      subs.add(cb);
      return () => void subs.delete(cb);
    },
  });
}

/* ============================================================
   보고 자료 클라우드 길 — 서버 먼저, 안 되면 Firebase (사장님 2026-12-24 '서버 우선 · Firebase 비상' 단계 3 — 그룹웨어 docs/SERVER_FIRST.md)
   - 서버(그룹웨어)가 Firestore REST v1 의 '앱이 쓰는 부분'과 같은 모양으로
     `<서버>/cloud/v1/projects/<프로젝트>/databases/(default)/documents/…` 를 열면,
     앱(b · a · 매니저 앱 D · 태블릿 D-1 · 근무자 화면)의 firestore.googleapis.com 요청을 그 주소로 먼저 보냄
   - 서버가 답하지 않거나(인터넷 · 시간 넘김) 5xx 면 원래 Firebase 로 — 404(없는 문서) · 403(권한) 같은 서버의 답은 그대로 믿음
   - 서버가 한 번 안 되면 2분 동안은 바로 Firebase (화면이 매번 기다리지 않게), 그 뒤 다시 서버
   - 로그인(identitytoolkit) 같은 다른 주소는 건드리지 않음 · 데스크가 Firebase 에 바로 쓰는 문서(FIREBASE_ONLY)는 단계 6 전까지 Firebase 에서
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

/** 서버 길이 열려도 **Firebase 에서 읽는 모음** — 키즈 통합데스크가 아직 Firebase 에 바로 쓰는 것 (2026-12-24 단계 3)
 *  서버 사본은 Firebase 에 바로 쓴 것을 낮 10분 · 밤 1시간마다 따라 받아, 서버에서 읽으면 데스크 실시간 현황이 늦어
 *  '통합데스크 소식 없음'(3분)이 잘못 뜸 → 단계 6(데스크가 서버로 보냄)이 끝나면 비움 */
export const FIREBASE_ONLY = ["deskLive", "deskStats", "deskSync", "deskVisits", "surveyInbox", "plans"] as const;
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
}

export type CloudFetch = ((url: string, init?: RequestInit) => Promise<Response>) & {
  /** 마지막 요청이 간 곳 */
  way(): "server" | "firebase";
};

/** fetch 대신 쓰는 것 — 서버 먼저, 안 되면 Firebase */
export function cloudFetcher(opts: CloudFetchOptions = {}): CloudFetch {
  const f = opts.fetch || ((url: string, init?: RequestInit) => fetch(url, init));
  const now = opts.now || (() => Date.now());
  let downUntil = 0;
  let last: "server" | "firebase" = "firebase";
  const go = async (url: string, init?: RequestInit): Promise<Response> => {
    const s = serverUrl(url, opts.server, init?.body);
    if (s && now() >= downUntil) {
      const ctl = typeof AbortController !== "undefined" && !init?.signal ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), opts.timeoutMs ?? SERVER_TIMEOUT_MS) : null;
      try {
        const res = await f(s, ctl ? { ...init, signal: ctl.signal } : init);
        if (res.status < 500) {
          last = "server";
          return res;
        }
      } catch {
        /* 인터넷 · 시간 넘김 → Firebase */
      } finally {
        if (timer) clearTimeout(timer);
      }
      downUntil = now() + (opts.downMs ?? SERVER_DOWN_MS);
    }
    last = "firebase";
    return f(url, init);
  };
  return Object.assign(go, { way: () => last });
}

/* ============================================================
   보고 자료 클라우드 길 — 서버 먼저, 안 되면 Firebase (사장님 2026-12-24 '서버 우선 · Firebase 비상' 단계 3 — 그룹웨어 docs/SERVER_FIRST.md)
   - 서버(그룹웨어)가 Firestore REST v1 의 '앱이 쓰는 부분'과 같은 모양으로
     `<서버>/cloud/v1/projects/<프로젝트>/databases/(default)/documents/…` 를 열면,
     앱(b · a · 매니저 앱 D · 태블릿 D-1 · 근무자 화면)의 firestore.googleapis.com 요청을 그 주소로 먼저 보냄
   - 서버가 답하지 않거나(인터넷 · 시간 넘김) 5xx 면 원래 Firebase 로 — 404(없는 문서) · 403(권한) 같은 서버의 답은 그대로 믿음
   - 서버가 한 번 안 되면 2분 동안은 바로 Firebase (화면이 매번 기다리지 않게), 그 뒤 다시 서버
   - 로그인(identitytoolkit) 같은 다른 주소는 건드리지 않음
   - **서버 주소가 비어 있으면 지금과 똑같이 Firebase 만** (서버 길이 열리기 전 · 견주기 전)
   ============================================================ */

export const FIRESTORE_ORIGIN = "https://firestore.googleapis.com";
/** 보고 자료 서버(그룹웨어) 주소 — 서버 길이 열리고 두 곳을 견준 뒤 넣음. 앱 빌드 때 VITE_REPORT_SERVER 가 있으면 그것이 이김 */
export const REPORT_SERVER = "";
/** 서버를 기다리는 시간 — 넘기면 Firebase 로 */
export const SERVER_TIMEOUT_MS = 5000;
/** 서버가 안 된 뒤 바로 Firebase 로 가는 동안 */
export const SERVER_DOWN_MS = 2 * 60_000;

/** firestore.googleapis.com 요청 주소 → 서버 주소 (서버가 없거나 다른 주소면 null) */
export function serverUrl(url: string, server: string | null | undefined): string | null {
  const s = (server || "").trim().replace(/\/+$/, "");
  if (!s || !url.startsWith(FIRESTORE_ORIGIN + "/v1/")) return null;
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
    const s = serverUrl(url, opts.server);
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

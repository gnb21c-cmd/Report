/* ============================================================
   나이스 NIBS(nibs.nicevan.co.kr) — 사람이 하는 순서 그대로
   로그인 → 로그인 시각 알림 [확인] → 거래조회 → 신용카드 → 통합거래조회
   → 가맹점(단말기) 고르기 → 조회기간 → 조회(돋보기) → 전체 엑셀(All) → 엑셀 비밀번호 · 사유 '정산 통계용' → 확인
   엑셀 비밀번호는 실행마다 새로 만들어 받자마자 풂 (어디에도 남기지 않음)
   공개 저장소라 기록(로그)에는 매출 숫자 · 가맹점 이름 · 회사 이름을 남기지 않음
   ============================================================ */
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium, type Browser, type BrowserContext, type Download, type Frame, type Locator, type Page, type Request, type Route } from "playwright";
import { mask, say } from "./okpos";

export const NIBS = "https://nibs.nicevan.co.kr/";
/** 나이스 화면 파일 주소 (서버가 대신 받아 넘겨줄 때 · 크롬이 직접 받는 파일을 셀 때) */
const NIBS_HOST = /nibs\.nicevan\.co\.kr/;

/** 통합거래조회 위 '거래집계내역' 합계 줄 */
export interface NiceSummary {
  count: number;
  /** 매출금액 (승인 − 취소) */
  sales: number;
  approve: number | null;
  cancel: number | null;
}
/** 로그인 화면 — 첫 화면(websquare.html)에서 들어가면 연결이 끊기는 때가 많고, login.jsp 에서는 잘 들어가짐 */
export const NIBS_LOGIN = "https://nibs.nicevan.co.kr/websquare/login.jsp";
export const NIBS_MAIN = "https://nibs.nicevan.co.kr/websquare/index.jsp";

/** 화면 구조를 알아볼 때 글자를 보여도 되는 낱말 (가맹점 · 회사 이름이 나오지 않게 정해 둔 것만) */
const SAFE_WORDS = ["로그인", "확인", "취소", "닫기", "거래조회", "신용카드", "통합거래조회", "조회", "엑셀", "다운로드", "전체", "All", "선택", "정산 통계용", "가맹점", "합계", "비밀번호", "사유", "거래상세내역", "엑셀비밀번호", "다운로드사유선택", "주요업무", "로그아웃", "인증번호 확인", "인증번호 전송", "이메일로 인증번호 받기", "알림톡으로 인증번호 받기", "인증번호"];

/** 글자 · 단추(input value 포함) 이름으로 — 띄어쓰기 · 줄바꿈 무시 */
const loose = (t: string) => new RegExp(`^\\s*${t.split("").filter((c) => c.trim()).map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s*")}\\s*$`);
/** 로그인 화면 위 창이 이런 내용이면 더 하지 않고 멈춤 (비밀번호 틀림 · 잠김 · 비밀번호 변경 · 추가 인증)
    2026-10-24 ~ 나이스 알림 "로그인 정보를 확인하세요." = 아이디 · 비밀번호가 맞지 않음 */
const LOGIN_STOP = /로그인 ?정보|일치하지|틀렸|틀립|잘못|오류|실패|잠금|잠겼|잠김|횟수|초과|만료|변경|인증|승인|차단|등록되지/;
/** 나이스가 로그인을 받아 주지 않음 (아이디 · 비밀번호 틀림 · 잠김 등) — 같은 비밀번호로 다시 넣지 않게 (extra.ts) */
export class NiceLoginRefused extends Error {}
/** 나이스가 점검 · 작업 중이라고 알리는 글 (로그인 칸 대신 나올 때) */
export const NIBS_DOWN = /점검|작업\s*중|서비스\s*(?:이용\s*)?(?:중단|불가)|일시\s*중(?:단|지)|이용\s*시간이\s*아닙/;
/** 2차 인증 창 (2026-11-25 ~ 나이스 로그인 2차 인증 — 알림톡 · 이메일 인증번호). LOGIN_STOP 의 '인증'보다 먼저 봄 — 거절이 아님 */
const LOGIN_OTP = /인증\s*번호/;
/** 2차 인증 — [인증번호 전송]을 누른 시각을 받아 메일함에서 꺼낸 번호를 돌려줌 (niceMail.ts) */
export type NiceOtp = (sentAt: Date) => Promise<string>;
/** 공개 기록용 — 아이디 · 메일 · '…님'(이름) · 숫자를 가림 */
const hide = (t: string, id: string) =>
  (id ? t.split(id).join("(아이디)") : t)
    .replace(/\S+@\S+/g, "(메일)")
    .replace(/\S*님/g, "○님")
    .replace(/\d+/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
/** 기록용 나이스 파일 주소 — 물음표 뒤를 떼고 앞 주소를 뺌 (숫자 가림) */
const pathOf = (u: string) => mask(u.replace(/[?;#].*$/, "").replace(/^https:\/\/nibs\.nicevan\.co\.kr/, ""));
const byName = (f: Frame, t: string) => f.getByText(loose(t)).or(f.getByRole("button", { name: loose(t) })).or(f.locator(`input[type=button][value="${t}"], input[type=submit][value="${t}"]`));
/** 누르기가 왜 안 됐는지 — Playwright 오류의 진행 기록에서 막은 것 한 줄 (덮은 요소 · 안 보임 · 움직임 …, 숫자 가림) */
export function blockedWhy(e: unknown): string {
  const lines = String((e as Error)?.message || e).split("\n");
  const hit = [...lines].reverse().find((l) => /intercepts pointer events|not visible|not stable|not enabled|outside of the viewport|detached|did not match/.test(l));
  return hit ? mask(hit.replace(/^\s*-\s*/, "").replace(/\s+/g, " ").trim()).slice(0, 160) : "";
}
/** 화면을 덮은 것을 알아본 결과 (uncover) */
type CoverSeen =
  | { state: "clear" }
  | { state: "close"; cover: string; win: string; ctl: string; text: string }
  | { state: "list"; cover: string }
  | { state: "wait"; cover: string; busy: boolean }
  | { state: "stuck"; cover: string; win?: string; text?: string };

/** 누를 칸 한가운데를 덮은 것 — 공지 · 안내 창이면 닫기 단추를 눌러 닫고, 처리 중 표시 · 바탕 덮개면 기다림, 목록 창이면 Esc
    (2026-12-13 — 나이스 점검 뒤 단말기 칸 누르기가 3번 다 5초를 넘김. 무엇이 덮었는지 화면을 못 봐서 흔한 모양을 모두 다룸)
    비밀번호 칸이 든 창(로그인 · 2차 인증 · 엑셀 비밀번호)은 닫지 않음. 칸이 든 창도 닫지 않음 */
const COVER_JS = `(target) => {
  const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity || 1) > 0; };
  const cls = (e) => (typeof e.className === "string" ? e.className : (e.className && e.className.baseVal) || "");
  const desc = (e) => e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (cls(e).trim() ? "." + cls(e).trim().split(/\\s+/).slice(0, 3).join(".") : "");
  const key = (e) => (e.id || "") + " " + cls(e);
  const WIN = /w2window|w2popup|popup|modal|layer|dialog|notice|alert/i;
  const LIST = /selectbox|autocomplete|combo|listbox|dropdown|calendar|datepicker/i;
  const BUSY = /process|loading|progress|spinner|wait/i;
  const BACK = /modal|dim|cover|mask|overlay|backdrop|block|shade/i;
  const r = target.getBoundingClientRect();
  if (!r.width || !r.height) return { state: "clear" };
  const x = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 2), y = Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 2);
  const top = document.elementFromPoint(x, y);
  if (!top || top === target || target.contains(top) || top.contains(target)) return { state: "clear" };
  const cover = desc(top);
  const chain = [];
  for (let e = top; e && e !== document.body && e !== document.documentElement; e = e.parentElement) chain.push(e);
  if (chain.some((e) => LIST.test(key(e)) && !e.contains(target))) return { state: "list", cover };
  const busy = chain.some((e) => BUSY.test(key(e)));
  const isWin = (e) => (WIN.test(key(e)) || /dialog/.test(e.getAttribute("role") || "")) && !e.contains(target) && !LIST.test(key(e));
  // 닫을 창 후보 = 덮은 것을 품은 창(바깥 창부터) + 덮은 것이 바탕 덮개면 화면에 떠 있는 창(위에 있는 것부터, 6개까지)
  const cands = chain.filter(isWin).reverse();
  const zOf = (e) => { let z = 0; for (let p = e; p && p !== document.body; p = p.parentElement) { const v = parseInt(getComputedStyle(p).zIndex, 10); if (!isNaN(v)) z = Math.max(z, v); } return z; };
  if (!busy && chain.some((e) => BACK.test(key(e)))) {
    const floats = [...document.querySelectorAll("[class*=w2window],[class*=w2popup],[class*=popup i],[class*=layer i],[class*=modal i],[class*=dialog i],[class*=notice i],[role=dialog],[role=alertdialog]")]
      .filter((e) => vis(e) && isWin(e) && !cands.includes(e) && !chain.includes(e))
      .sort((a, b) => zOf(b) - zOf(a));
    cands.push(...floats.slice(0, 6));
  }
  const label = (e) => ((e.innerText || e.value || e.getAttribute("title") || e.getAttribute("alt") || "") + "").replace(/\\s+/g, "");
  let stuck = null;
  for (const w of cands) {
    const text = (w.innerText || "").replace(/\\s+/g, " ").trim().slice(0, 120);
    // 칸이 든 창(로그인 · 2차 인증 · 엑셀 비밀번호 · 입력 창)은 닫지 않음
    if (w.querySelector("input[type=password], input[type=text]:not([readonly]), textarea")) { stuck = stuck || { state: "stuck", cover, win: desc(w), text }; continue; }
    const ctls = [...w.querySelectorAll("button,a,input[type=button],input[type=submit],input[type=image],img,span,div,[role=button]")].filter((e) => vis(e) && e.querySelectorAll("*").length < 4);
    const pick =
      ctls.find((e) => /close|btn_?cls|btnx|btn_x\\b/i.test(key(e)) && !/disclose|enclose/i.test(key(e))) ||
      ctls.find((e) => /^(닫기|창닫기|close)$/i.test(label(e))) ||
      ctls.find((e) => /^(x|×|✕|✖)$/i.test(label(e))) ||
      ctls.find((e) => /^확인$/.test(label(e))) ||
      ctls.find((e) => /^(오늘|하루|다시).*(보지|열지|그만)/.test(label(e)));
    if (!pick) { stuck = stuck || { state: "stuck", cover, win: desc(w), text }; continue; }
    const ctl = desc(pick) + (label(pick) ? " '" + label(pick).slice(0, 12) + "'" : "");
    for (const type of ["mousedown", "mouseup", "click"]) pick.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    return { state: "close", cover, win: desc(w), ctl, text };
  }
  if (busy || !stuck) return { state: "wait", cover, busy };
  return stuck;
}`;
/** 요소를 받아 COVER_JS 를 부르는 함수 — 글로 만든 함수라 화면 안에서 그대로 돎 (Playwright 는 글로 준 식은 부르지 않음) */
const seeCover = new Function("target", `return (${COVER_JS})(target);`) as (target: unknown) => CoverSeen;

/** 사람처럼 단계 사이에 쉼 (1.5 ~ 3초) */
const pause = (min = 1500, max = 3000) => new Promise((r) => setTimeout(r, min + Math.random() * (max - min)));

export class Nibs {
  private downloads: Download[] = [];
  failLogs = 0;
  /** 아직 다 안 온 나이스 화면 파일 수 (2026-12-16 — 느린 밤엔 새로고침하지 않고 기다리려고 · 못 찾았을 때 '나이스 서버가 느림'을 가리려고) */
  inflight = 0;
  /** 로그인 칸 기다리기 (밀리초) — 처음 · 새로고침 뒤 · 화면 파일이 아직 오는 중일 때 가장 길게 (시험은 짧게 바꿔 씀) */
  loginWait = { first: 20000, again: 25000, most: 150000 };
  /** 나이스 화면 파일을 크롬이 직접 받는지 — false 면 서버가 대신 받아 넘겨줌(route — 해외 접속이 끊기던 때 넣은 것) (2026-12-17) */
  direct = false;
  /** 크롬이 직접 받는 동안 아직 다 안 온 나이스 화면 파일 */
  live = new Set<Request>();
  /** 나이스 화면 파일 — 받음 · 못 받음 (빈 화면일 때 까닭으로) */
  files = { ok: 0, failed: 0 };
  /** 로그인 전 화면 오류 (스크립트 오류 · 콘솔 오류, 숫자 가림) — 빈 화면일 때 까닭으로 */
  jsErrors: string[] = [];
  /** 앞 수집에서 로그인 칸이 나온 받는 방식 — 서버가 켜져 있는 동안 다음 수집은 그 방식부터 (2026-12-17) */
  static preferDirect = false;
  private relay: ((route: Route) => Promise<void>) | null = null;
  private routed = false;
  private loggedIn = false;
  private constructor(
    private browser: Browser,
    private ctx: BrowserContext,
    private page: Page,
  ) {}

  static async open(): Promise<Nibs> {
    const browser = await chromium.launch();
    // 보통 PC 크롬처럼 (headless 표시가 있으면 막는 곳이 있음)
    const ua = (await browser.newPage().then(async (p) => {
      const u = await p.evaluate(() => navigator.userAgent);
      await p.close();
      return u;
    })).replace(/HeadlessChrome/g, "Chrome");
    const ctx = await browser.newContext({ locale: "ko-KR", timezoneId: "Asia/Seoul", acceptDownloads: true, viewport: { width: 1600, height: 1000 }, userAgent: ua.replace(/X11; Linux x86_64/, "Windows NT 10.0; Win64; x64") });
    await ctx.addInitScript("globalThis.__name = (f) => f");
    const page = await ctx.newPage();
    const n = new Nibs(browser, ctx, page);
    // 나이스 서버가 해외(GitHub) 접속을 가끔 끊음 (ERR_CONNECTION_CLOSED · EMPTY_RESPONSE) → 요청마다 조금 쉬고 3번까지 다시 받음
    // 다시 받기는 그 파일 · 그 요청만 (로그인을 새로 하는 것 아님). 넘겨주기(302)는 브라우저가 따라가게 그대로 돌려줌
    // 2026-12-17 — 이 방식(서버가 대신 받아 넘겨줌)으로 로그인 화면이 빈 채로 멈추면 크롬이 직접 받는 방식으로 바꿔 다시 엶 (login · useDirect)
    n.relay = async (route) => {
      n.inflight++;
      try {
        for (let i = 0; i < 4; i++) {
          try {
            const res = await route.fetch({ maxRedirects: 0, timeout: 40000 });
            if (i > 0 && n.failLogs++ < 15) say(`[다시 받음 ${i}번째] ${mask(route.request().url().replace(/[?;].*$/, "").replace(/^https:\/\/nibs\.nicevan\.co\.kr/, ""))}`);
            return await route.fulfill({ response: res });
          } catch (e) {
            // 왜 못 받았는지 (2026-12-17 — 예전엔 말없이 다시 받아 까닭이 안 남았음)
            if (n.failLogs++ < 15) say(`[대신 받기 실패 ${i + 1}번째] ${pathOf(route.request().url())} — ${mask(String((e as Error)?.message || e).split("\n")[0]).slice(0, 120)}`);
            await new Promise((r) => setTimeout(r, 700 * (i + 1)));
          }
        }
        await route.abort("connectionclosed").catch(() => {});
      } finally {
        n.inflight--;
      }
    };
    await n.useDirect(Nibs.preferDirect);
    const watch = (p: Page) => {
      p.on("dialog", async (d) => {
        say(`[알림창] ${mask(d.message())}`);
        await d.accept().catch(() => {});
      });
      p.on("download", (d) => n.downloads.push(d));
      // 크롬이 직접 받는 나이스 화면 파일 — 오는 중 · 받음 · 못 받음 (서버가 대신 받을 때도 받음 · 못 받음은 여기서 셈)
      p.on("request", (r) => {
        if (n.direct && NIBS_HOST.test(r.url())) n.live.add(r);
      });
      p.on("requestfinished", (r) => {
        n.live.delete(r);
        if (NIBS_HOST.test(r.url())) n.files.ok++;
      });
      p.on("requestfailed", (r) => {
        n.live.delete(r);
        if (NIBS_HOST.test(r.url())) n.files.failed++;
        if (n.failLogs++ < 15) say(`[연결 실패] ${pathOf(r.url())} — ${r.failure()?.errorText || ""}`);
      });
      p.on("response", (r) => {
        if (r.status() >= 400 && n.failLogs++ < 15) say(`[응답 ${r.status()}] ${pathOf(r.url())}`);
      });
      // 화면 오류 — 화면 파일은 다 왔는데 그려지지 않을 때 까닭 (로그인 전만, 숫자 가림)
      p.on("pageerror", (e) => n.jsError(String((e as Error)?.message || e)));
      p.on("console", (m) => {
        if (m.type() === "error") n.jsError(`콘솔 ${m.text()}`);
      });
    };
    watch(page);
    ctx.on("page", watch);
    return n;
  }

  /** 받는 방식 — direct = 크롬이 직접 받음 · 아니면 서버가 대신 받아 넘겨줌 (2026-12-17) */
  private async useDirect(direct: boolean) {
    if (direct && this.routed) {
      await this.ctx.unroute(NIBS_HOST, this.relay!);
      this.routed = false;
    }
    if (!direct && !this.routed) {
      await this.ctx.route(NIBS_HOST, this.relay!);
      this.routed = true;
    }
    this.direct = direct;
  }

  /** 아직 다 안 온 나이스 화면 파일 — 서버가 대신 받는 것 + 크롬이 직접 받는 것 */
  pending() {
    return this.inflight + this.live.size;
  }

  /** 로그인 전 화면 오류 한 줄 (6개까지 · 숫자 · 메일 · 이름 가림) */
  jsError(m: string) {
    if (this.loggedIn || this.jsErrors.length >= 6) return;
    const t = hide(m, "").slice(0, 140);
    if (!t || this.jsErrors.includes(t)) return;
    this.jsErrors.push(t);
    say(`[화면 오류] ${t}`);
  }

  /** 로그아웃하고 닫음 — 세션을 남기면 다음 접속을 나이스가 막기도 함 */
  async close() {
    const out = await this.visible((f) => f.locator('[id$="btn_LogOut"]')).catch(() => null);
    if (out) {
      await out.click({ timeout: 3000 }).catch(() => {});
      await this.closeAlerts(1500).catch(() => {});
    }
    await this.browser.close();
  }

  /** 따로 뜬 창(다운로드 창 등) 닫기 */
  async closePopups() {
    for (const p of this.ctx.pages()) if (p !== this.page && !p.isClosed()) await p.close().catch(() => {});
  }

  /** 아직 들어가 있는지 (오류 화면 · 로그아웃이면 false) */
  async alive(): Promise<boolean> {
    if (this.page.url().startsWith("chrome-error")) return false;
    return !!(await this.visible((f) => f.locator('[id$="btn_LogOut"]')));
  }

  /** 열린 창(팝업 창 포함) · 틀 전부 */
  private frames(): Frame[] {
    return this.ctx.pages().flatMap((p) => (p.isClosed() ? [] : p.frames()));
  }

  /** 보이는 것 중 첫째 (모든 창 · 틀에서) */
  private async visible(make: (f: Frame) => Locator, ms = 0): Promise<Locator | null> {
    for (let t = 0; ; t += 500) {
      for (const f of this.frames()) {
        const all = make(f);
        const n = await all.count().catch(() => 0);
        for (let i = 0; i < n; i++) {
          const el = all.nth(i);
          if (await el.isVisible().catch(() => false)) return el;
        }
      }
      if (t >= ms) return null;
      await this.page.waitForTimeout(500);
    }
  }

  private async clickText(text: string, ms = 10000): Promise<boolean> {
    const el = await this.visible((f) => byName(f, text), ms);
    if (!el) return false;
    await this.press(el, `'${text}'`);
    return true;
  }

  /** 누를 칸 위를 덮은 것 걷기 (COVER_JS) — 닫을 창은 닫고(4번까지), 처리 중 표시는 ms 까지 기다림, 목록 창은 Esc.
      걷혔으면 null, 그대로면 덮은 것 이름 (오류 글에 씀) */
  private async uncover(el: Locator, what: string, ms = 8000): Promise<string | null> {
    await el.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
    let closes = 0;
    let waited = "";
    for (let t = 0; ; t += 500) {
      const s = (await el.evaluate(seeCover).catch(() => ({ state: "clear" }))) as CoverSeen;
      if (s.state === "clear") {
        if (waited) say(`[덮개 사라짐] ${what} — ${Math.round(t / 100) / 10}초 기다림`);
        return null;
      }
      if (s.state === "close") {
        say(`[덮개 닫음] ${what} — 창 ${mask(s.win)} · 단추 ${mask(s.ctl)}${s.text ? ` · 글 ${hide(s.text, "").slice(0, 80)}` : ""}`);
        if (++closes > 4) return `창 ${mask(s.win)} (닫아도 다시 뜸)`;
        await this.page.waitForTimeout(800);
        continue;
      }
      if (s.state === "list") {
        say(`[목록 창 닫음] ${what} — ${mask(s.cover)}`);
        await el.page().keyboard.press("Escape").catch(() => {});
        if (++closes > 4) return `목록 창 ${mask(s.cover)}`;
        await this.page.waitForTimeout(500);
        continue;
      }
      const name = s.state === "stuck" ? `창 ${mask(s.win || s.cover)}${s.text ? ` '${hide(s.text, "").slice(0, 60)}'` : ""}` : `${s.busy ? "처리 중 표시" : "덮개"} ${mask(s.cover)}`;
      if (!waited) {
        waited = name;
        say(`[덮개 기다림] ${what} — ${name}`);
      }
      if (t >= ms) {
        say(`[덮개 그대로] ${what} — ${name} (${Math.round(ms / 1000)}초)`);
        return name;
      }
      await this.page.waitForTimeout(500);
    }
  }

  /** 누르기 — 덮은 것을 먼저 걷고 누름, 그래도 막히면 무엇이 막는지 남기고 한 번 더 걷고 누름 (2026-12-13)
      그래도 안 되면 무엇이 막았는지 한 줄로 오류 (예전엔 'locator.click: Timeout 5000ms exceeded.' 만 남아 까닭을 몰랐음) */
  private async press(el: Locator, what: string) {
    await this.uncover(el, what);
    const first = await el.click({ timeout: 5000 }).then(
      () => null,
      (e) => e as Error,
    );
    if (!first) return;
    const why1 = blockedWhy(first);
    say(`[누르기 막힘] ${what} — ${why1 || mask(String(first.message).split("\n")[0])}`);
    const left = await this.uncover(el, what, 20000);
    const second = await el.click({ timeout: 5000 }).then(
      () => null,
      (e) => e as Error,
    );
    if (!second) return;
    throw new Error(`${what} 누르기가 막힘 — ${left || blockedWhy(second) || why1 || mask(String(second.message).split("\n")[0])}`);
  }

  /** 화면 구조 기록 — 아이디 · 종류 · 정해 둔 낱말만 (숫자 가림) */
  async probe(label: string) {
    say(`--- 화면 구조 (${label}) ---`);
    for (const p of this.ctx.pages()) say(`창: ${mask(p.url().replace(/\?.*$/, ""))}`);
    for (const f of this.frames()) {
      const items = (await f
        .evaluate(`(() => {
          const out = [];
          for (const el of document.querySelectorAll("input,select,button,a,[role=button],img[onclick],[class*=btn],[class*=selectbox],[id*=btn],[id*=Btn]")) {
            const r = el.getBoundingClientRect();
            if (!r.width || !r.height) continue;
            out.push({ tag: el.tagName.toLowerCase(), id: el.id || "", cls: String(el.className || "").slice(0, 60), type: el.getAttribute("type") || "", title: el.getAttribute("title") || el.getAttribute("alt") || "", text: (el.innerText || el.value || "").trim().slice(0, 40) });
            if (out.length > 150) break;
          }
          // 메뉴 글자 (정해 둔 낱말만, 띄어쓰기 · 줄바꿈 무시)
          const safe = ${JSON.stringify(SAFE_WORDS.map((w) => w.replace(/\s/g, "")))};
          for (const el of document.querySelectorAll("li,a,span,div,p,label,td,th,button")) {
            if (el.children.length > 1) continue;
            const t = (el.innerText || "").replace(/\\s/g, "");
            if (!safe.includes(t)) continue;
            const r = el.getBoundingClientRect();
            if (!r.width || !r.height) continue;
            out.push({ tag: el.tagName.toLowerCase(), id: el.id || "", cls: String(el.className || "").slice(0, 60), type: "", title: "", text: t });
            if (out.length > 260) break;
          }
          // 왼쪽 파란 줄 (메뉴 아이콘) — 화면 왼쪽 90px 안
          let left = 0;
          for (const el of document.querySelectorAll("body *")) {
            const r = el.getBoundingClientRect();
            if (!r.width || !r.height || r.left > 90 || r.width > 120 || r.top > 500) continue;
            const t = (el.innerText || el.value || "").replace(/\\s/g, "");
            out.push({ tag: "왼쪽 " + el.tagName.toLowerCase(), id: el.id || "", cls: String(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className || "").slice(0, 60), type: el.getAttribute("type") || "", title: el.getAttribute("title") || el.getAttribute("alt") || "", text: safe.includes(t) ? t : t ? "(" + t.length + "자)" : "" });
            if (++left > 60) break;
          }
          return out;
        })()`)
        .catch(() => [])) as { tag: string; id: string; cls: string; type: string; title: string; text: string }[];
      if (!items.length) continue;
      say(`틀: ${mask(f.url().replace(/\?.*$/, ""))} · ${items.length}개`);
      const safe = (s: string) => (SAFE_WORDS.map((w) => w.replace(/\s/g, "")).includes(s.replace(/\s/g, "")) ? s.trim() : s ? `(${s.length}자)` : "");
      for (const x of items) say(`  ${x.tag}${x.type ? `[${x.type}]` : ""} #${mask(x.id)} .${mask(x.cls)}${x.title ? ` title=${safe(x.title)}` : ""}${x.text ? ` 글=${safe(x.text)}` : ""}`);
    }
  }

  /** 로그인 칸(비밀번호) 기다리기 (2026-12-16 — 12 · 15 · 16일 밤 '로그인 칸을 못 찾음'):
      예전엔 20초 뒤 새로고침 · 25초 뒤 포기 — 그런데 화면 파일 하나는 40초 × 4번까지 다시 받으므로(route) 나이스가 느린 밤엔
      파일이 오기 전에 새로고침으로 받던 것을 버리고, 다시 짧게 기다려 늘 실패했음. 이제 파일이 아직 오는 중이면 새로고침하지 않고 가장 길게(most) 기다림 */
  private async loginBox(ms: number): Promise<Locator | null> {
    const start = Date.now();
    let told = false;
    for (;;) {
      const el = await this.visible((f) => f.locator("input[type=password]"), 0);
      if (el) {
        if (told) say(`로그인 칸 나옴 (${Math.round((Date.now() - start) / 1000)}초)`);
        return el;
      }
      const spent = Date.now() - start;
      if (spent >= this.loginWait.most || (spent >= ms && this.pending() <= 0)) return null;
      if (spent >= ms && !told) {
        told = true;
        say(`로그인 칸이 아직 없음 — 나이스 화면 파일 ${this.pending()}개가 아직 오는 중이라 새로고침하지 않고 더 기다림`);
      }
      await this.page.waitForTimeout(500);
    }
  }

  /** 지금 화면 글 (제목 · 본문 400자) · 요소 수 */
  private async seen(): Promise<{ t: string; x: string; n: number }> {
    return (await this.page
      .evaluate(`(() => ({ t: document.title || "", x: ((document.body && document.body.innerText) || "").replace(/\\s+/g, " ").trim().slice(0, 400), n: document.querySelectorAll("body *").length }))()`)
      .catch(() => ({ t: "", x: "", n: -1 }))) as { t: string; x: string; n: number };
  }

  /** 지금 화면 모양 한 줄 — 요소 · 스크립트(파일 주소, 숫자 가림) · 화면 파일 받음 · 못 받음 · 오는 중 · 화면 오류 (2026-12-17 — 빈 화면의 까닭을 보려고)
      로그인 전 공개 화면이라 손님 · 매출 자료 없음 */
  private async pageShape(): Promise<string> {
    const s = (await this.page
      .evaluate(
        `(() => ({ n: document.querySelectorAll("body *").length, all: document.getElementsByTagName("*").length, len: document.documentElement ? document.documentElement.outerHTML.length : 0, js: Array.from(document.scripts).map((x) => (x.getAttribute("src") || "").replace(/^https?:\\/\\/[^/]+/, "").replace(/[?#;].*$/, "") || "(글)") }))()`,
      )
      .catch(() => null)) as { n: number; all: number; len: number; js: string[] } | null;
    const files = `파일 받음 ${this.files.ok} · 못 받음 ${this.files.failed} · 오는 중 ${this.pending()}`;
    if (!s) return `화면을 못 읽음 · ${files}`;
    const js = s.js.length ? ` (${s.js.slice(0, 4).map((x) => mask(x)).join(", ")})` : "";
    return `${this.direct ? "크롬이 직접 받음" : "서버가 대신 받음"} · 요소 ${s.n}개 · 전체 ${s.all}개 · 글자 ${s.len} · 스크립트 ${s.js.length}개${js} · ${files} · 화면 오류 ${this.jsErrors.length}개`;
  }

  /** 로그인 칸이 없을 때 나이스가 보여 준 화면 한 마디 (2026-12-16 — 밤 22시대 로그인 칸이 안 나와 까닭을 몰랐음)
      점검 안내 · 빈 화면 · 다른 화면 글 + 해 본 길 + 첫 화면 오류. 로그인 전 공개 화면이라 손님 · 매출 자료 없음 — 그래도 숫자 · 메일 · 아이디는 가림 */
  private async loginSeen(id: string, tried = ""): Promise<string> {
    const seen = await this.seen();
    const text = hide(`${seen.t} ${seen.x}`, id);
    const n = this.pending();
    const slow = n > 0 ? ` · 화면 파일 ${n}개가 아직 오는 중 (나이스 서버가 느림)` : "";
    say(`[로그인 칸 없음] 주소 ${this.where()} · 제목 · 글 '${text.slice(0, 200) || "(없음)"}' · ${await this.pageShape()}${slow}`);
    const way = tried ? ` · ${tried}` : "";
    const err = this.jsErrors.length ? ` · 화면 오류 '${this.jsErrors[0].slice(0, 90)}'` : "";
    if (NIBS_DOWN.test(`${seen.t} ${seen.x}`)) return `나이스 점검 안내 화면 '${text.slice(0, 80)}'${slow}`;
    if (!seen.x) return `빈 화면 (요소 ${seen.n}개)${slow || " · 나이스 화면이 덜 열림"}${way}${err}`;
    return `다른 화면 '${text.slice(0, 80)}'${slow}${way}`;
  }

  /** 지금 창 주소 (물음표 뒤 · 숫자 가림) */
  private where() {
    return this.ctx
      .pages()
      .map((p) => mask(p.url().replace(/\?.*$/, "")))
      .join(" | ");
  }

  /** 화면 열기 — null 이면 열림, 아니면 못 연 까닭 (숫자 가림) */
  private async openPage(url: string, label: string): Promise<string | null> {
    // 90초 — 서버가 대신 받을 때 파일마다 40초 × 4번까지 다시 받는데(위 relay) 예전엔 화면 열기를 40초에 끊어 다시 받기가 소용없었음 (2026-12-16)
    let why = "";
    const res = await this.page.goto(url, { waitUntil: "domcontentloaded", timeout: 90000 }).catch((e) => {
      why = mask(String(e.message).split("\n")[0]).replace(/^page\.goto:\s*/, "").replace(/\s+at\s+https?:\S+$/, "").slice(0, 120);
      return null;
    });
    if (res && res.status() < 400) {
      say(`${label} 열림 (${this.direct ? "크롬이 직접 받음" : "서버가 대신 받음"} · 응답 ${res.status()} · ${mask(res.headers()["content-type"] || "종류 모름")})`);
      return null;
    }
    if (res) why = `응답 ${res.status()}`;
    say(`${label} 열기 실패 (${this.direct ? "크롬이 직접 받음" : "서버가 대신 받음"}): ${why || "응답 없음"}`);
    return why || "응답 없음";
  }

  async login(id: string, pw: string, otp?: NiceOtp) {
    const p = this.page;
    // 로그인 칸이 나올 때까지 세 길 (2026-12-17 — 12/15 밤부터 새벽 · 아침까지 '빈 화면 (요소 0개)': 화면 파일은 다 왔는데(오는 중 0) 그려지지 않았고,
    //   예전엔 같은 방식(서버가 대신 받아 넘겨줌)으로 새로고침만 해서 늘 같았음)
    //   ① 앞 수집에서 된 받는 방식으로 로그인 화면 → ② 다른 받는 방식으로 로그인 화면 → ③ 크롬이 직접 나이스 첫 화면(로그인 화면 주소가 바뀌었을 때)
    //   점검 안내 화면이면 더 하지 않음. 열리지 않으면 5 · 10초 쉬고 다음 길
    const first = this.direct;
    const ways = [
      { direct: first, url: NIBS_LOGIN, label: "로그인 화면", wait: this.loginWait.first },
      { direct: !first, url: NIBS_LOGIN, label: "로그인 화면", wait: this.loginWait.again },
      { direct: true, url: NIBS, label: "나이스 첫 화면", wait: this.loginWait.again },
    ];
    let pwBox: Locator | null = null;
    let opened = false;
    let why = "";
    const tried: string[] = [];
    for (const [i, w] of ways.entries()) {
      if (i > 0) {
        say(`로그인 칸이 없음 — ${opened ? await this.pageShape() : `못 엶 (${why})`} → ${w.direct ? "크롬이 직접 받아" : "서버가 대신 받아"} ${w.label} 다시 엶`);
        if (!opened) await p.waitForTimeout(5000 * i);
      }
      await this.useDirect(w.direct);
      const bad = await this.openPage(w.url, w.label);
      if (bad) {
        why = bad;
        continue;
      }
      opened = true;
      tried.push(`${w.direct ? "크롬이 직접" : "서버가 대신"} 받은 ${w.label}`);
      pwBox = await this.loginBox(w.wait);
      if (pwBox) {
        if (i > 0) say(`로그인 칸 나옴 — ${w.direct ? "크롬이 직접" : "서버가 대신"} 받은 ${w.label} (이 서버는 다음 수집도 이 받는 방식부터)`);
        break;
      }
      const s = await this.seen();
      if (NIBS_DOWN.test(`${s.t} ${s.x}`)) break; // 점검 안내 — 다른 길도 같음
    }
    // 하나도 못 열면 까닭 (2026-12-13 — 예전엔 '(undefined)' 로만 남아 나이스가 멈췄는지 · 막혔는지 몰랐음)
    if (!opened) throw new Error(`로그인 화면을 못 엶 — 3번 다 (${why || "응답 없음"}) · 나이스 서버 점검이나 접속 장애일 수 있음`);
    if (!pwBox) throw new Error(`로그인 칸(비밀번호)을 못 찾음 — ${await this.loginSeen(id, tried.length > 1 ? `${tried.join(" · ")} 모두` : "")}`);
    Nibs.preferDirect = this.direct;
    // 아이디 칸 = 비밀번호 칸 앞의 보이는 글 칸
    const idBox = await this.visible((f) => f.locator("input:not([type=password]):not([type=hidden]):not([type=checkbox]):not([type=radio])"));
    if (!idBox) throw new Error("로그인 칸(아이디)을 못 찾음");
    await pause();
    await idBox.click();
    await idBox.pressSequentially(id, { delay: 90 + Math.random() * 60 });
    await pause(600, 1200);
    await pwBox.click();
    await pwBox.pressSequentially(pw, { delay: 90 + Math.random() * 60 });
    await pause(600, 1200);
    say(`로그인 화면: ${this.where()}`);
    await pwBox.press("Enter");
    await p.waitForTimeout(3000);
    say(`Enter 뒤: ${this.where()}`);
    if (await pwBox.isVisible().catch(() => false)) {
      // 로그인 화면 위에 창이 떴으면(2026-10-24 ~ — 로그인 단추가 가려져 30초 멈추던 것) 그 글을 남기고(숫자 · 이름 · 아이디는 가림)
      //   비밀번호 · 잠김 · 변경 · 추가 인증 창이면 더 하지 않고 멈춤 (다시 넣으면 계정이 잠길 수 있음 — 사람이 나이스에서 풀어야 함)
      //   그 밖의 안내 창이면 [확인]만 누르고 들어가지는지 기다림 (로그인을 다시 넣지 않음)
      const pop = await this.loginPopup(id);
      if (pop) {
        say(`[로그인 화면 위 창] ${pop}`);
        if (LOGIN_OTP.test(pop)) await this.secondStep(otp);
        else if (LOGIN_STOP.test(pop)) throw new NiceLoginRefused(`로그인 안 됨 — 나이스 창: ${pop}`);
        else {
          const ok = await this.visible((f) => byName(f, "확인"));
          if (ok) await ok.click({ timeout: 5000 }).catch(() => {});
        }
      } else {
        const btn = await this.visible((f) => f.locator("button, a, input[type=button], input[type=submit], [role=button]").filter({ hasText: /^\s*로그인\s*$/ }));
        if (btn) await btn.click({ timeout: 10000 });
        else await this.clickText("로그인", 2000);
      }
    }
    // 들어가졌는지 = 로그아웃 단추 또는 왼쪽 메뉴가 보임 · 로그인 시각 알림 → [확인]
    let inside = false;
    let reopened = false;
    for (let t = 0; t < 45000; t += 1000) {
      const ok = await this.visible((f) => byName(f, "확인"));
      if (ok) {
        await ok.click({ timeout: 5000 }).catch(() => {});
        say(`알림 확인 (${t / 1000}초) → ${this.where()}`);
        await p.waitForTimeout(800);
      }
      inside = !!(await this.visible((f) => f.locator('[id*="LogOut" i], [id*="Logout" i]'))) || !!(await this.visible((f) => byName(f, "거래조회")));
      // 로그인 직후 연결이 끊겨 오류 화면이 되는 때 — 로그인은 서버에 남아 있을 수 있어 메인 화면을 한 번 직접 엶 (다시 로그인 아님)
      if (p.url().startsWith("chrome-error")) {
        if (reopened) throw new Error(`화면을 못 읽음 (${t / 1000}초)`);
        reopened = true;
        say("로그인 뒤 오류 화면 → 메인 화면을 직접 엶");
        await p.waitForTimeout(3000);
        await p.goto(NIBS_MAIN, { waitUntil: "domcontentloaded", timeout: 40000 }).catch(() => {});
        await p.waitForTimeout(3000);
        say(`→ ${this.where()}`);
        continue;
      }
      if (inside && !ok && t >= 3000) break; // 알림이 늦게 뜰 수 있어 3초는 더 봄
      // 들어가졌는데(index.jsp) 화면이 비어 있으면 — 나이스 화면 파일이 덜 온 것 → 새로고침 (로그인은 유지됨)
      if (!inside && (t === 15000 || t === 30000) && /index\.jsp/.test(p.url())) {
        const n = await p.evaluate("document.querySelectorAll('body *').length").catch(() => -1);
        say(`메인 화면이 비어 있음 (요소 ${n}개) → 새로고침`);
        await p.reload({ waitUntil: "domcontentloaded", timeout: 40000 }).catch(() => {});
        await p.waitForTimeout(3000);
      }
      await p.waitForTimeout(1000);
    }
    if (inside) {
      this.loggedIn = true;
      say("로그인 됨");
      return;
    }
    throw new Error("로그인 안 됨 — 아이디 · 비밀번호(NICE_ID · NICE_PW)를 확인해 주세요");
  }

  /** 보이는 것 가운데 마지막 (창 제목과 단추가 같은 글일 때 — 단추가 뒤에 있음) */
  private async lastVisible(make: (f: Frame) => Locator, ms = 0): Promise<Locator | null> {
    for (let t = 0; ; t += 500) {
      let last: Locator | null = null;
      for (const f of this.frames()) {
        const all = make(f);
        const n = await all.count().catch(() => 0);
        for (let i = 0; i < n; i++) if (await all.nth(i).isVisible().catch(() => false)) last = all.nth(i);
      }
      if (last || t >= ms) return last;
      await this.page.waitForTimeout(500);
    }
  }

  /** 2차 인증 (2026-11-25 ~) — '이메일로 인증번호 받기' → [인증번호 전송] → 메일함에서 번호(otp) → 넣고 [인증번호 확인]
      번호는 3분 안에 넣어야 함 · 못 받거나 틀리면 한 번만 새로 전송. 번호는 기록에 남기지 않음 */
  private async secondStep(otp?: NiceOtp) {
    // 메일함이 없으면 거절이 아니라 설정이 빠진 것 — 계정 잠김 표시를 남기지 않게 보통 오류로
    if (!otp) throw new Error("나이스 2차 인증 창이 떴는데 인증번호 메일함(NICE_MAIL_HOST · NICE_MAIL_USER · NICE_MAIL_PW)이 없음");
    const codeBox = () => this.lastVisible((f) => f.locator('input[placeholder*="인증번호"]'));
    for (let round = 1; round <= 2; round++) {
      const tab = await this.visible((f) => byName(f, "이메일로 인증번호 받기"), 10000);
      if (!tab) throw new Error("2차 인증 창에서 '이메일로 인증번호 받기'를 못 찾음");
      await tab.click({ timeout: 5000 });
      await pause(700, 1300);
      const send = await this.lastVisible((f) => byName(f, "인증번호 전송"), 5000);
      if (!send) throw new Error("2차 인증 창에서 '인증번호 전송' 단추를 못 찾음");
      const sentAt = new Date();
      await send.click({ timeout: 5000 });
      say(`2차 인증 — 이메일로 인증번호 전송 (${round}번째)`);
      await this.page.waitForTimeout(1500);
      // '전송했습니다' 같은 알림 → [확인] (단추 글이 '확인' 하나뿐인 것만 — '인증번호 확인'은 아님)
      await this.closeAlerts(1000);
      const okAlert = await this.visible((f) => byName(f, "확인"));
      if (okAlert) await okAlert.click({ timeout: 3000 }).catch(() => {});
      let code: string;
      try {
        code = await otp(sentAt);
      } catch (e) {
        if (round === 1 && !/들어가지 못함/.test(String((e as Error)?.message))) {
          say(`인증번호 메일을 못 받음 (${mask(String((e as Error).message)).slice(0, 80)}) → 한 번 더 전송`);
          continue;
        }
        throw e;
      }
      const box = await codeBox();
      if (!box) throw new Error("2차 인증 창에서 인증번호 칸을 못 찾음");
      await box.click({ timeout: 5000 });
      await box.fill("");
      await box.pressSequentially(code, { delay: 80 + Math.random() * 60 });
      await pause(500, 900);
      const confirm = await this.lastVisible((f) => byName(f, "인증번호 확인"), 5000);
      if (!confirm) throw new Error("2차 인증 창에서 '인증번호 확인' 단추를 못 찾음");
      await confirm.click({ timeout: 5000 });
      say("2차 인증 — 인증번호 넣고 확인");
      await this.page.waitForTimeout(3000);
      // 창이 닫혔으면 끝 (로그인 시각 알림 [확인]은 아래 기다림이 누름)
      if (!(await codeBox())) return;
      const msg = await this.loginPopup("");
      say(`2차 인증 창이 그대로 — ${msg || "글 없음"}`);
      await this.closeAlerts(1500);
      if (round === 2) throw new Error("2차 인증이 끝나지 않음 (인증번호가 맞지 않거나 시간이 지남)");
    }
    throw new Error("2차 인증 — 인증번호 메일을 두 번 다 못 받음");
  }

  /** 로그인 화면 위에 뜬 창의 글 — 떠 있는 창(나이스 화면 창 · 팝업 · 알림)이나 로그인 단추를 덮은 것. 없으면 "" (공개 기록용으로 가림) */
  private async loginPopup(id: string): Promise<string> {
    for (const f of this.frames()) {
      const t = (await f
        .evaluate(`(() => {
          const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
          const out = [];
          // 알림창 먼저 — 없으면 떠 있는 창 (로그인 칸이 든 바탕 창은 뺌)
          for (const sel of ["[class*=alert],[class*=Alert],[role=alertdialog]", "[class*=w2window],[class*=w2popup],[class*=popup],[class*=Popup],[class*=modal],[class*=Modal],[role=dialog]"]) {
            for (const el of document.querySelectorAll(sel)) {
              if (el.querySelector("input[type=password]")) continue;
              const t = (el.innerText || "").trim();
              if (t && vis(el) && !out.some((x) => x.includes(t.slice(0, 160)))) out.push(t.slice(0, 160));
            }
            if (out.length) break;
          }
          if (!out.length)
            for (const b of document.querySelectorAll("button,a,input[type=button],input[type=submit],[role=button]")) {
              if (!vis(b) || !/^\\s*로그인\\s*$/.test(b.innerText || b.value || "")) continue;
              const r = b.getBoundingClientRect();
              let top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              if (!top || b.contains(top) || top.contains(b)) continue;
              while (top.parentElement && top.parentElement !== document.body && (top.innerText || "").trim().length < 8) top = top.parentElement;
              out.push(((top.innerText || "").trim() || "(글 없는 덮개 " + top.tagName.toLowerCase() + ")").slice(0, 160));
            }
          return out.join(" / ");
        })()`)
        .catch(() => "")) as string;
      if (t) return hide(t, id);
    }
    return "";
  }

  /** 화면 안 알림창(로그인 시각 등)의 [확인] — 떠 있는 동안 다 누름 */
  private async closeAlerts(ms: number) {
    for (let t = 0; t <= ms; t += 500) {
      let ok = await this.visible((f) => f.locator('[id*="alert_"][id$="btn_Confirm"], [id*="alert_"][id$="btn_confirm"]'));
      if (!ok) ok = await this.visible((f) => f.locator('[id*="alert_"] input[type=button]').filter({ hasText: /./ }).or(f.locator('[id*="alert_"] input[type=button][value="확인"]')));
      if (ok) {
        await ok.click({ timeout: 5000 }).catch(() => {});
        say("알림창 확인");
        await this.page.waitForTimeout(700);
        continue;
      }
      await this.page.waitForTimeout(500);
    }
  }

  /** 거래조회 → 신용카드 → 통합거래조회 */
  async openSearch() {
    // 로그인 시각 알림이 늦게 떠서 메뉴를 가림
    await this.closeAlerts(4000);
    // 새로고침 뒤에는 왼쪽 메뉴가 늦게 채워짐 → 메뉴가 보일 때까지 기다림 (30초)
    const menuItem = (f: Frame) => f.locator('[id^="mf_side_gen_topMenu_"][id$="_btn_menu"]').filter({ hasText: loose("거래조회") });
    if (!(await this.visible(menuItem, 15000))) {
      // 메뉴 자료를 못 받은 것 → 메인 화면만 새로고침 (로그인은 유지됨)
      say("왼쪽 메뉴가 비어 있음 → 메인 화면 새로고침");
      await this.page.reload({ waitUntil: "domcontentloaded", timeout: 40000 }).catch(() => {});
      await this.page.waitForTimeout(3000);
      await this.closeAlerts(3000);
      if (!(await this.visible(menuItem, 30000))) {
        const n = await this.page.evaluate("document.querySelectorAll('#mf_side_gen_topMenu li').length").catch(() => -1);
        throw new Error(`왼쪽 메뉴가 안 채워짐 (새로고침 뒤에도, 메뉴 칸 ${n}개)`);
      }
    }
    // 알림창이 몇 초 뒤에 떠서 메뉴를 가리기도 함 → 짧게 눌러 보고, 막히면 알림창 닫고 다시
    let clicked = false;
    for (let t = 0; t < 40000 && !clicked; t += 3000) {
      const menu = (await this.visible((f) => f.locator('[id^="mf_side_gen_topMenu_"][id$="_btn_menu"]').filter({ hasText: loose("거래조회") }), 3000)) || (await this.visible((f) => byName(f, "거래조회")));
      if (!menu) throw new Error("메뉴 '거래조회' 를 못 찾음");
      clicked = await menu.click({ timeout: 2000 }).then(
        () => true,
        () => false,
      );
      if (!clicked) {
        await this.closeAlerts(1000);
        await this.uncover(menu, "메뉴 '거래조회'", 3000);
      }
    }
    if (!clicked) throw new Error("메뉴 '거래조회' 가 눌리지 않음 (알림창에 가림)");
    say("거래조회 누름");
    await pause();
    await this.page.waitForTimeout(800);
    if (!(await this.visible((f) => byName(f, "통합거래조회"), 2000))) {
      if (!(await this.clickText("신용카드"))) throw new Error("메뉴 '신용카드' 를 못 찾음");
      await this.page.waitForTimeout(800);
    }
    if (!(await this.clickText("통합거래조회"))) throw new Error("메뉴 '통합거래조회' 를 못 찾음");
    if (!(await this.visible((f) => byName(f, "거래상세내역"), 30000))) throw new Error("통합거래조회 화면이 안 열림");
    await this.page.waitForTimeout(1500);
    say("통합거래조회 열림");
  }

  /** 통합거래조회 화면 안 요소 (탭 번호가 바뀌어도 끝 아이디로) */
  private async el(suffix: string, ms = 5000): Promise<Locator> {
    const el = await this.visible((f) => f.locator(`[id$="_body_${suffix}"]`), ms);
    if (!el) throw new Error(`화면에서 '${suffix}' 를 못 찾음`);
    return el;
  }

  /** 가맹점(단말기 번호) 고르기 — 검색해서 고르는 칸: 번호를 치고 목록에서 고름 */
  async pickTerminal(cat: string) {
    await pause();
    await this.closeAlerts(500);
    const re = new RegExp(`\\[\\s*${cat}\\s*\\]`);
    // 평소엔 글자('선택')만 보이고, 누르면 입력칸이 나옴
    let box = await this.visible((f) => f.locator('[id$="_body_sbx_CatIdS_input"]'), 500);
    if (!box) {
      await this.press(await this.el("sbx_CatIdS"), "가맹점 칸");
      await this.page.waitForTimeout(700);
      box = await this.el("sbx_CatIdS_input");
    }
    await this.press(box, "가맹점 입력칸");
    await box.press("Control+A");
    await box.pressSequentially(cat, { delay: 60 });
    await this.page.waitForTimeout(1200);
    // 목록에서 그 번호 줄 (입력칸 자신은 빼고)
    let item: Locator | null = null;
    for (const f of this.frames()) {
      const all = f.getByText(re);
      const n = await all.count().catch(() => 0);
      for (let i = 0; i < n && !item; i++) {
        const x = all.nth(i);
        if ((await x.evaluate((e: any) => e.tagName).catch(() => "")) === "INPUT") continue;
        if (await x.isVisible().catch(() => false)) item = x;
      }
      if (item) break;
    }
    if (item) await this.press(item, "가맹점 목록 줄");
    else {
      await box.press("ArrowDown");
      await box.press("Enter");
    }
    await this.page.waitForTimeout(800);
    const label = await this.visible((f) => f.locator('[id$="_body_sbx_CatIdS_label"]'));
    const v = (await box.inputValue().catch(() => "")) + " " + (label ? await label.innerText().catch(() => "") : "");
    if (!v.includes(cat)) throw new Error(`가맹점이 골라지지 않음 (${item ? "목록 누름" : "목록 없음"})`);
  }

  /** 조회기간 (YYYY-MM-DD 두 칸) */
  async setDates(from: string, to: string) {
    await pause();
    const boxes = [await this.el("wfm_day_ibx_frDay"), await this.el("wfm_day_ibx_toDay")];
    const put = async (el: Locator, d: string) => {
      await this.press(el, "조회기간 칸");
      await el.press("Control+A");
      await el.pressSequentially(d.replace(/-/g, ""), { delay: 40 });
      await el.press("Tab");
      await this.page.waitForTimeout(300);
      if ((await el.inputValue()).replace(/-/g, "") !== d.replace(/-/g, "")) {
        await el.fill(d);
        await el.press("Tab");
      }
      const v = (await el.inputValue()).replace(/-/g, "");
      if (v !== d.replace(/-/g, "")) throw new Error("조회기간이 들어가지 않음");
    };
    await put(boxes[0], from);
    await put(boxes[1], to);
  }

  /** 조회(돋보기) → 위 '거래집계내역' 합계 줄 (모르면 null)
      칸 순서: 총건수 · 매출건수 · 매출금액 · 부가세 · 봉사료 · 면세금액 · 승인건수 · 승인금액 · 취소건수 · 취소금액 */
  async search(): Promise<NiceSummary | null> {
    await pause();
    await this.press(await this.el("btn_Search"), "조회(돋보기)");
    await this.page.waitForLoadState("networkidle", { timeout: 30000 }).catch(() => {});
    await this.page.waitForTimeout(2500);
    await this.closeAlerts(1000);
    const sum = await this.visible((f) => f.getByText("합계", { exact: true }));
    if (!sum) return null;
    const row = (await sum.evaluate((el: any) => (el.closest("tr") || el.parentElement)?.innerText || "").catch(() => "")) as string;
    const nums = (row.replace(/합계/, "").match(/-?[\d,]+/g) || []).map((x) => Number(x.replace(/,/g, "")));
    if (nums.length < 3) return null;
    return { count: nums[0], sales: nums[2], approve: nums.length >= 10 ? nums[7] : null, cancel: nums.length >= 10 ? Math.abs(nums[9]) : null };
  }

  /** 따로 뜬 엑셀 다운로드 창 — 오류 화면이면 닫고 단추를 한 번 더 누름 */
  private async popupWindow(): Promise<Page | null> {
    for (let attempt = 0; attempt < 2; attempt++) {
      for (let t = 0; t < 20000; t += 500) {
        const w = this.ctx.pages().find((p) => p !== this.page && !p.isClosed() && /popup\.html|chrome-error/.test(p.url()));
        if (w && w.url().startsWith("chrome-error")) {
          say("다운로드 창이 오류 화면 → 닫고 한 번 더");
          await w.close().catch(() => {});
          break;
        }
        if (w && (await w.locator("#mf_ibx_password").isVisible().catch(() => false))) return w;
        await this.page.waitForTimeout(500);
      }
      if (attempt === 0) {
        await pause();
        await this.press(await this.el("btnPexl2"), "전체 엑셀");
      }
    }
    return null;
  }

  /** 전체 엑셀(All) → 비밀번호 · 사유 '정산 통계용' → 받은 파일과 그 비밀번호 */
  async excelAll(): Promise<{ buf: Uint8Array; password: string }> {
    const password = randomBytes(6).toString("hex"); // 영문 · 숫자 12자
    const before = this.downloads.length;
    for (const p of this.ctx.pages()) if (p !== this.page && !p.isClosed()) await p.close().catch(() => {});
    await pause();
    await this.press(await this.el("btnPexl2"), "전체 엑셀");
    // 전체 엑셀 다운로드 창 = 따로 뜨는 창 popup.html (#mf_ibx_password · #mf_sbx_reasonS · #mf_btn_selectData)
    const win = await this.popupWindow();
    if (!win) throw new Error("엑셀 다운로드 창이 안 뜸");
    await pause(800, 1500);
    const pw = win.locator("#mf_ibx_password");
    await pw.click({ timeout: 5000 });
    await pw.pressSequentially(password, { delay: 80 });
    await pause(600, 1200);
    // 다운로드 사유 — 정산 통계용
    const reason = win.locator("#mf_sbx_reasonS");
    await reason.click({ timeout: 5000 });
    await win.waitForTimeout(700);
    const item = win.getByText("정산 통계용", { exact: true });
    let picked = false;
    for (let i = (await item.count()) - 1; i >= 0 && !picked; i--)
      if (await item.nth(i).isVisible().catch(() => false)) {
        await item.nth(i).click({ timeout: 5000 });
        picked = true;
      }
    if (!picked) {
      await reason.press("ArrowDown").catch(() => {});
      await reason.press("Enter").catch(() => {});
    }
    await win.waitForTimeout(500);
    if (!/정산/.test(await win.locator("#mf_sbx_reasonS_label").innerText().catch(() => ""))) throw new Error("사유 '정산 통계용' 이 골라지지 않음");
    await pause(600, 1200);
    // 사유 목록이 아직 덮고 있으면 닫고, 보통 누르기가 막히면 화면 안에서 직접 누름
    await win.keyboard.press("Escape").catch(() => {});
    const ok = win.locator("#mf_btn_selectData");
    const how = await ok.click({ timeout: 5000 }).then(
      () => "누름",
      async (e) => {
        await ok.evaluate((el: any) => el.click());
        return `직접 누름 (${mask(String((e as Error).message).split("\n").find((l) => /intercept|visible|stable|viewport|enabled/.test(l)) || "").slice(0, 80)})`;
      },
    );
    say(`  다운로드 창 확인 — ${how}`);
    for (let t = 0; t < 90000 && this.downloads.length === before; t += 500) await this.page.waitForTimeout(500);
    const d = this.downloads[this.downloads.length - 1];
    if (this.downloads.length === before || !d) throw new Error("엑셀 파일이 90초 안에 안 옴");
    const path = await d.path();
    if (!path) throw new Error("엑셀 파일을 못 받음");
    // 따로 뜬 다운로드 창이 남아 있으면 닫음
    for (const p of this.ctx.pages()) if (p !== this.page && !p.isClosed()) await p.close().catch(() => {});
    return { buf: new Uint8Array(await readFile(path)), password };
  }
}

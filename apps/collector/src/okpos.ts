/* ============================================================
   OKPOS 점주 웹(nice.okpos.co.kr) — 사람이 하는 순서 그대로
   로그인 → 매출관리 → 매출현황 → 영수증별매출상세현황 → 매장 고르기 → 조회일자 → 조회 → 엑셀
   DB 에 손대지 않고 점주 계정으로 볼 수 있는 화면만 읽음
   공개 저장소라 실행 기록(로그)에는 매출 숫자 · 매장 이름 · 회사 이름을 남기지 않음
   ============================================================ */
import { readFile } from "node:fs/promises";
import { chromium, type Browser, type Dialog, type Frame, type Page } from "playwright";
import * as XLSX from "xlsx";

export const LOGIN = "https://nice.okpos.co.kr/login/login_form.jsp";
const MENU = ["매출관리", "매출현황", "영수증별매출상세현황"];
export type Store = "cafe" | "kids";

/** 공개 기록에 남겨도 되는 모양으로 — 숫자 4자리 이상 · 물음표 뒤 값 가림 */
export const mask = (s: string) =>
  String(s)
    .replace(/([?&][^=&#]+)=[^&#]*/g, "$1=…")
    .replace(/\d{4,}/g, "#")
    .slice(0, 200);
export const say = (...xs: unknown[]) => console.log(...xs);

/** OK포스가 서버 작업으로 엑셀 받기를 잠시 막을 때 띄우는 안내 창 (2026-12-15 — 낮부터 엑셀을 누르면 이 창만 뜨고 파일이 안 와
    칸마다 90초씩 헛기다리고 다시 로그인했음) */
export const EXCEL_BLOCKED = /엑셀\s*다운로드를?\s*(?:잠시\s*)?제한/;
export class OkposExcelBlocked extends Error {
  /** why = 화면 표(조회 리스트)로 못 읽은 까닭 · how = notice(안내 창) · nofile(안내 창 없이 파일만 안 옴 — 2026-12-17 17:30 ~)
      · screen(엑셀은 누르지 않고 리스트만 — 2026-12-18 사장님: 엑셀은 언제 풀릴지 모름) */
  constructor(why = "", how: "notice" | "nofile" | "screen" = "notice") {
    super(
      how === "screen"
        ? `OK포스 조회 리스트(화면 표)를 못 읽음${why ? ` — ${why}` : ""} (엑셀은 나이스정보통신이 막아 둬 쓰지 않음) — 다음 차례에 다시 읽음`
        : `${how === "nofile" ? `OK포스 엑셀 파일이 ${EXCEL_WAIT_MS / 1000}초 안에 안 옴 (안내 창 없음)` : "OK포스가 엑셀 다운로드를 잠시 막아 둠 (OK포스 서버 작업 안내 창)"}${why ? ` · 화면 표로도 못 읽음 — ${why}` : ""} — 풀리면 다음 차례부터 저절로 받음`,
    );
    this.name = "OkposExcelBlocked";
  }
}
/** 엑셀 파일을 기다리는 시간 — 넘으면 안내 창이 없어도 조회한 화면 표를 읽음 (2026-12-18, 예전 90초 헛기다림 뒤 실패) */
export let EXCEL_WAIT_MS = 45_000;
/** 시험용 — 기다리는 시간 바꾸기 */
export const setExcelWait = (ms: number) => void (EXCEL_WAIT_MS = ms);
/** 리스트(화면 표)를 못 읽었을 때 엑셀을 눌러 볼지 — 기본 끔 (사장님 2026-12-18: "엑셀은 언제 풀릴지 모르니 리스트상의 내역을 활용") · 시험에서만 켬 */
export let EXCEL_FALLBACK = false;
export const setExcelFallback = (on: boolean) => void (EXCEL_FALLBACK = on);

/** 화면 표에서 꼭 있어야 하는 칸 (receipt.ts parseReceiptSheet 와 같은 이름) */
const GRID_NEED: [string, string[]][] = [
  ["포스번호", ["포스번호", "포스"]],
  ["영수증번호", ["영수증번호", "영수번호"]],
  ["구분", ["구분"]],
  ["상품명", ["상품명"]],
  ["수량", ["수량"]],
  ["실매출액", ["실매출액", "실매출"]],
];
/** 한 영수증 여러 줄을 화면이 합쳐 보여 주는 칸 — 비어 있으면 위 줄 값 (엑셀은 줄마다 값이 있음) */
const GRID_MERGED = ["포스번호", "포스", "영수증번호", "영수번호", "구분", "테이블명", "최초주문", "결제시각"];
const gridNum = (v: string) => {
  const n = Number(String(v).replace(/[,\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

/** 화면 표를 읽은 그대로 — info 는 기록용 표 모양(값 없음): 머리 줄 수 · 마지막 줄 번호 · 줄 수(RowCount) · 합계 줄 자리 · 소계 줄 수 */
export type GridRead = {
  heads: string[][];
  rows: string[][];
  sum: string[] | null;
  date: string;
  info?: { hr: number; lastRow: number; rowCount: number; sumAt: string; sub: number };
};
const SUM_AT: Record<string, string> = { end: "끝줄", in: "표 가운데", below: "표 바로 아래", sumtext: "합계 칸(GetSumText)", none: "없음" };
/** 표 모양 한 줄 (값 없음) — 못 읽었을 때 기록에 */
export function gridInfo(g: GridRead): string {
  const i = g.info;
  return i ? `머리 ${i.hr}줄 · 마지막 줄 ${i.lastRow} · 줄 수 ${i.rowCount} · 읽은 줄 ${g.rows.length} · 합계 줄 ${SUM_AT[i.sumAt] || i.sumAt}${i.sub ? ` · 소계 줄 ${i.sub}` : ""}` : `읽은 줄 ${g.rows.length}`;
}

/** 화면 표(머리 · 줄 · 합계 줄 글자) → 엑셀과 같은 행 × 칸 — 합계 줄 실매출 · 수량이 줄마다 더한 값과 딱 맞을 때만 (아니면 까닭을 던짐)
    엑셀 위쪽 '조회일자' 줄도 만들어 넣어 날짜 검사가 그대로 되게 함. 영수증이 하나도 없고 합계가 0 이면 lines 0 (엑셀 '출력할 자료가 없습니다'와 같음) */
export function gridTable(g: GridRead, date: string): { table: string[][]; lines: number } {
  if (normDay(g.date) !== date) throw new Error(`화면 조회일자가 요청한 날과 다름`);
  const cols = Math.max(0, ...g.heads.map((h) => h.length), ...g.rows.map((r) => r.length));
  // 머리 = 칸마다 맨 아래 머리 줄 글자 (비면 위 줄)
  const head = Array.from({ length: cols }, (_, c) => {
    for (let r = g.heads.length - 1; r >= 0; r--) {
      const t = String(g.heads[r]?.[c] ?? "").replace(/\s+/g, "").trim();
      if (t) return t;
    }
    return "";
  });
  const at = (names: string[]) => head.findIndex((h) => names.includes(h));
  const miss = GRID_NEED.filter(([, names]) => at(names) < 0).map(([k]) => k);
  if (miss.length) throw new Error(`화면 표에 ${miss.join(" · ")} 칸이 없음 (머리: ${mask(head.join("|")).slice(0, 120)})`);
  const cName = at(["상품명"]);
  const cKind = at(["구분"]);
  // 견줄 칸 — 수량 · 실매출액은 꼭, 총매출액 · 할인액은 있으면 (합계 줄에 값이 있을 때)
  const money: [string, number][] = (
    [
      ["수량", at(["수량"])],
      ["실매출", at(["실매출액", "실매출"])],
      ["총매출", at(["총매출액", "총매출"])],
      ["할인", at(["할인액", "총할인액"])],
    ] as [string, number][]
  ).filter(([, c]) => c >= 0);
  if (!g.sum) throw new Error("화면 표에 합계 줄이 없어 다 읽었는지 알 수 없음");
  // 포스 1 · 2 는 영수증번호가 각각 0001 부터 — 포스번호 + 영수증번호가 한 짝. 화면이 합쳐 보여 주는 칸은 비면 위 줄 값
  const merged = head.map((h, i) => (GRID_MERGED.includes(h) ? i : -1)).filter((i) => i >= 0);
  const rows: string[][] = [];
  let prev: string[] | null = null;
  for (const r0 of g.rows) {
    const r = Array.from({ length: cols }, (_, c) => String(r0[c] ?? "").trim());
    // 상품명이 빈 줄은 금액도 없을 때만 버림 (엑셀에는 있는 줄 — 버리면 합계가 어긋남)
    if (!r[cName] && !money.some(([, c]) => gridNum(r[c]) !== 0)) continue;
    if (prev) for (const c of merged) if (!r[c]) r[c] = prev[c];
    rows.push(r);
    prev = r;
  }
  const sumOf = (rs: string[][], c: number) => Math.round(rs.reduce((t, r) => t + gridNum(r[c]), 0));
  const target = money.filter(([k, c]) => k === "수량" || k === "실매출" || String(g.sum![c] ?? "").trim() !== "");
  const want = (c: number) => Math.round(gridNum(g.sum![c] ?? ""));
  const same = (rs: string[][]) => target.every(([, c]) => sumOf(rs, c) === want(c));
  // 영수증번호 · 포스번호가 값으로 채워져 앞 0 이 빠진 줄(170)은 다른 줄과 같은 자리 수(0170)로 — 포스 · 영수증 짝이 어긋나지 않게
  for (const c of [at(["영수증번호", "영수번호"]), at(["포스번호", "포스"])].filter((c) => c >= 0)) {
    const lens = new Map<number, number>();
    for (const r of rows) if (/^\d+$/.test(r[c])) lens.set(r[c].length, (lens.get(r[c].length) || 0) + 1);
    const w = [...lens.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 0;
    for (const r of rows) if (/^\d+$/.test(r[c]) && r[c].length < w) r[c] = r[c].padStart(w, "0");
  }
  if (!rows.length) {
    if (target.every(([, c]) => want(c) === 0)) return { table: [[`조회일자 : ${date}`], head], lines: 0 };
    throw new Error("화면 표에 줄이 없는데 합계 줄은 0 이 아님 — 다 안 읽혔을 수 있어 안 씀");
  }
  // 매출은 더하고 반품은 뺌 — 엑셀처럼 반품 줄이 음수면 그대로, 화면이 반품을 양수로 보이면 음수로 바꿔 견줌
  let use = rows;
  if (!same(rows) && cKind >= 0) {
    const flipped = rows.map((r) =>
      r[cKind] === "반품" ? r.map((v, c) => (money.some(([, m]) => m === c) && gridNum(v) > 0 ? `-${v}` : v)) : r,
    );
    if (same(flipped)) use = flipped;
  }
  if (!same(use)) {
    // 값은 남기지 않고 같음 · 다름과 어느 쪽이 큰지만 (줄을 덜 읽었는지 · 더 읽었는지 알게)
    const how = ([k, c]: [string, number]) => {
      const a = sumOf(use, c), b = want(c);
      return `${k} ${a === b ? "같음" : a > b ? "다름(줄 합이 큼)" : "다름(줄 합이 작음)"}`;
    };
    throw new Error(`화면 표 줄을 더한 값이 합계 줄과 다름 (${target.map(how).join(" · ")}) — 다 안 읽혔을 수 있어 안 씀`);
  }
  const sumRow = Array.from({ length: cols }, (_, c) => (c === 0 ? "합계" : String(g.sum![c] ?? "").trim()));
  return { table: [[`조회일자 : ${date}`], head, ...use, sumRow], lines: use.length };
}
const normDay = (s: string) => {
  const m = String(s).match(/(\d{4})[-./]?(\d{1,2})[-./]?(\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}` : "";
};
/** 로그인 때 이 안내가 뜨면 거절 — 잠김 · 비밀번호 틀림 · 로그인 실패 · 로그인 제한 (2026-12-18) */
export const LOGIN_REFUSED_ALERT = /잠[기겼김금]|잠금|비밀번호.{0,12}(?:틀|일치하지|오류|확인)|아이디.{0,12}(?:틀|일치하지|없|확인)|로그인.{0,8}(?:실패|제한)|접속.{0,6}제한/;
/** OK포스 로그인 거절인지 (login 이 던진 글) — 다시 로그인하면 계정이 잠길 수 있어 바로 멈춤 */
export const isLoginRefused = (e: unknown) => /^로그인 안 됨/.test(String((e as Error | undefined)?.message ?? ""));
/** 엑셀 받기를 OK포스가 막은 것인지 — 다시 로그인해도 소용없으니 바로 멈춤 */
export const isExcelBlocked = (e: unknown) => e instanceof OkposExcelBlocked || (e as Error | undefined)?.name === "OkposExcelBlocked";

/** 엑셀 → 행 × 칸 (입력 화면 excel.ts 와 같게) */
export function readRows(buf: Uint8Array): unknown[][] {
  const book = XLSX.read(buf, { type: "array", cellDates: false, cellNF: false, cellText: false });
  const ws = book.Sheets[book.SheetNames[0]];
  return ws ? XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: "", blankrows: false }) : [];
}

/** 조건이 맞을 때까지 기다림 (화면 안 식) */
async function until(f: Frame, expr: string, ms: number): Promise<boolean> {
  for (let t = 0; t < ms; t += 500) {
    if (await f.evaluate(expr).catch(() => false)) return true;
    await f.page().waitForTimeout(500);
  }
  return false;
}

export class Okpos {
  private constructor(
    private browser: Browser,
    private page: Page,
  ) {}

  static async open(): Promise<Okpos> {
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ locale: "ko-KR", timezoneId: "Asia/Seoul", acceptDownloads: true });
    // tsx(esbuild)가 함수 이름 도우미 __name 을 끼워 넣음 → 화면 안에서도 있게
    await ctx.addInitScript("globalThis.__name = (f) => f");
    const page = await ctx.newPage();
    const ok = new Okpos(browser, page);
    page.on("dialog", async (d) => {
      ok.lastAlert = mask(d.message());
      say(`[알림창] ${ok.lastAlert}`);
      await d.accept().catch(() => {});
    });
    // 공지 팝업 창은 바로 닫음 — 닫기 전에 주소(물음표 앞 · 숫자 가림)만 기록 (엑셀 받기가 새 창으로 바뀌었는지 보려고, 2026-12-18)
    page.on("popup", (p) => {
      // 새 창은 처음에 빈 주소 — 주소가 잡힐 때까지 3초만 기다렸다가 적고 닫음
      void p
        .waitForURL((u) => u.href !== "about:blank", { timeout: 3000, waitUntil: "commit" })
        .catch(() => {})
        .then(() => {
          const u = p.url();
          say(`[새 창] ${mask((u && u !== "about:blank" ? u : "").split("?")[0] || "(빈 주소)")} — 닫음`);
          return p.close();
        })
        .catch(() => {});
    });
    return ok;
  }

  /** 마지막 알림창 글 (가린 것) — 로그인이 거절됐을 때 OK포스가 무엇이라 했는지 까닭에 넣음 */
  lastAlert = "";

  close() {
    return this.browser.close();
  }

  /** 로그인 — 거절되면(로그인 화면 그대로 · 잠김 · 비밀번호 틀림 안내) '로그인 안 됨 — …' 으로 던짐
      (그룹웨어 서버는 이 글로 OK포스 거절을 알아보고, 열쇠를 다시 넣을 때까지 로그인하지 않음 — 계정 잠김 막기, 2026-12-18) */
  async login(id: string, pw: string) {
    const p = this.page;
    const res = await p.goto(LOGIN, { waitUntil: "domcontentloaded", timeout: 30000 });
    if (!res || res.status() >= 400) throw new Error(`로그인 화면을 못 엶 (${res?.status()})`);
    await p.waitForSelector("#user_pwd", { timeout: 15000 });
    await p.fill("#user_id", id);
    await p.fill("#user_pwd", pw);
    this.lastAlert = "";
    const go = p.locator("img[onclick*='doSubmit']").first();
    if (await go.count()) await go.click();
    else await p.press("#user_pwd", "Enter");
    await p.waitForLoadState("networkidle", { timeout: 20000 }).catch(() => {});
    const told = () => (this.lastAlert ? ` (OK포스 안내: '${this.lastAlert.slice(0, 80)}')` : "");
    // 로그인이 안 된 채 잠김 · 비밀번호 틀림 안내가 떴거나 로그인 화면 그대로면 거절 (2026-12-18 — 사장님이 OK포스 계정 잠김을 봄)
    if (!(await p.locator("text=매출관리").count()) && !p.frames().some((f) => f.url().includes("top_frame"))) {
      await p.waitForTimeout(3000);
      if (LOGIN_REFUSED_ALERT.test(this.lastAlert) || p.url().includes("login_form"))
        throw new Error(`로그인 안 됨${told()} — 아이디 · 비밀번호(OKPOS_ID · OKPOS_PW) · 계정 잠김을 확인해 주세요`);
    }
    say("로그인 됨");
  }

  /** 영수증별매출상세현황 화면 (틀 MainFrm) */
  async openReceipts(): Promise<Frame> {
    for (const m of MENU) {
      let ok = false;
      for (const f of this.page.frames()) {
        const el = f.getByText(m, { exact: true }).first();
        if (await el.isVisible().catch(() => false)) {
          await el.click({ timeout: 5000 });
          ok = true;
          break;
        }
      }
      if (!ok) throw new Error(`메뉴 '${m}' 를 못 찾음`);
      await this.page.waitForTimeout(1500);
    }
    const mf = this.page.frame({ name: "MainFrm" });
    // 60초까지 기다림 — 오케이포스가 느린 저녁엔 20초 안에 안 열려 19:30 ~ 20:30 마감 전 수집이 모두 멈춘 적 있음 (2026-11-13)
    if (!mf || !(await until(mf, `!!document.getElementById("ss_SHOP_NM") && typeof doAction === "function"`, 60000))) throw new Error("영수증별매출상세현황 화면이 안 열림");
    say("영수증별매출상세현황 열림");
    return mf;
  }

  /** 매장 고르기 — 키즈: 이름에 '키즈', 카페: 이름에 '카페'(키즈 아님) */
  async pickShop(mf: Frame, store: Store) {
    await mf.click("#ss_SHOP_NM");
    let pf: Frame | undefined;
    for (let t = 0; t < 15000 && !pf; t += 500) {
      await this.page.waitForTimeout(500);
      pf = this.page.frames().find((f) => f.url().includes("shop_group_type_tree.jsp"));
    }
    if (!pf || !(await until(pf, `typeof mySheet1 !== "undefined" && mySheet1.LastRow() > 0`, 20000))) throw new Error("매장선택 창이 안 열림");
    const grid = (await pf.evaluate(`(() => {
      const s = mySheet1; const out = [];
      for (let r = 0; r <= s.LastRow(); r++) { const row = []; for (let c = 0; c <= s.LastCol(); c++) row.push(String(s.GetCellText(r, c))); out.push(row); }
      return out;
    })()`)) as string[][];
    const head = grid[0];
    const cName = head.indexOf("매장명");
    const cCode = head.indexOf("매장코드");
    if (cName < 0 || cCode < 0) throw new Error("매장선택 표 모양이 다름");
    const shops = grid.map((r, i) => ({ i, name: r[cName] || "", code: r[cCode] || "" })).filter((x) => x.i > 0 && x.code);
    const pick = shops.filter((x) => (store === "kids" ? /키즈/.test(x.name) : /카페/.test(x.name) && !/키즈/.test(x.name)));
    if (pick.length !== 1) {
      const kinds = shops.map((x) => [/키즈/.test(x.name) && "키즈", /카페/.test(x.name) && "카페", /아스타나/.test(x.name) && "아스타나"].filter(Boolean).join("+") || "그 밖").join(" / ");
      throw new Error(`${store} 매장을 하나로 못 고름 (${pick.length}곳 · 매장 이름 모양: ${kinds})`);
    }
    const row = pick[0].i;
    const how = await pf.evaluate(`(() => {
      mySheet1.SelectCell(${row}, ${cName});
      if (typeof mySheet1_OnDblClick === "function") { mySheet1_OnDblClick(${row}, ${cName}); return "OnDblClick"; }
      if (typeof mySheet1_OnClick === "function") { mySheet1_OnClick(${row}, ${cName}); return "OnClick"; }
      return "";
    })()`);
    if (!(await until(mf, `!!document.getElementById("ss_SHOP_CD").value`, 4000))) {
      // 화면 함수로 안 되면 사람처럼 그 칸을 두 번 누름
      await pf.getByText(pick[0].name, { exact: true }).first().dblclick({ timeout: 5000 }).catch(() => {});
    }
    if (!(await until(mf, `!!document.getElementById("ss_SHOP_CD").value`, 6000))) throw new Error(`${store} 매장이 선택되지 않음 (${how || "누름 함수 없음"})`);
    await until(mf, `document.getElementById("ss_POS_NO") && document.getElementById("ss_POS_NO").options.length > 0`, 8000);
    say(`${store} 매장 고름 (${how || "두 번 누름"})`);
  }

  /** 그 날짜 조회 → **조회한 화면 표를 바로 읽음** (사장님 2026-12-18 — 나이스정보통신이 14일 무렵 공격을 받은 뒤 엑셀 내려받기를 막아 둠:
      사람이 눌러도 안 받아지고 로그인 · 조회는 됨) — 합계 줄과 줄마다 더한 값이 딱 맞으면 엑셀을 누르지 않고 같은 모양 엑셀로 만들어 돌려줌 (screen: true)
      화면 표가 안 맞거나 못 읽으면 엑셀은 누르지 않고 OkposExcelBlocked('screen' — 다시 로그인해도 같음, 다음 차례에 다시)
      — 사장님 2026-12-18 "엑셀은 언제 풀릴지 모르니 리스트상의 내역을 활용". EXCEL_FALLBACK(시험용)을 켜면 그때만 엑셀을 한 번 눌러 봄
      ('엑셀 다운로드를 잠시 제한' 안내 창이 뜨거나 45초 안에 파일이 안 오면 막힘)
      allowEmpty: 영수증이 0줄이면 rows 0 (오늘 마감 전 · 키즈 — OKPOS 가 '출력할 자료가 없습니다'만 띄우고 파일을 안 줌) */
  async download(mf: Frame, date: string, opts: { allowEmpty?: boolean } = {}): Promise<{ buf: Uint8Array; rows: number; name: string; screen?: boolean }> {
    await mf.evaluate(`document.getElementById("date1").value = ${JSON.stringify(date)}`);
    await mf.evaluate(`window.__searched = false; (function () { var old = window.mySheet1_OnSearchEnd; window.mySheet1_OnSearchEnd = function () { window.__searched = true; if (old) return old.apply(this, arguments); }; })(); fnSearch();`);
    const done = await until(mf, `window.__searched === true`, 60000);
    const rows = Number(await mf.evaluate("mySheet1.RowCount()"));
    if (!done && !(rows > 0)) throw new Error("조회가 60초 안에 안 끝남");
    if (opts.allowEmpty && done && rows === 0) return { buf: new Uint8Array(), rows: 0, name: "" };
    // 1) 조회한 화면 표 — 사람이 보는 것과 같은 줄 · 합계 (사장님 2026-12-15 · 12-18)
    let why = "";
    let g: GridRead | null = null;
    try {
      g = await this.readGrid(mf);
      const t = gridTable(g, date);
      if (t.lines === 0) {
        say(`  화면 표로 읽음 — 영수증 없음 (합계 0)`);
        if (opts.allowEmpty) return { buf: new Uint8Array(), rows: 0, name: "", screen: true };
        throw new Error("화면 표에 영수증이 없음");
      }
      say(`  화면 표로 읽음 — 줄 ${t.lines}개 · 합계 줄과 일치 (${gridInfo(g)})`);
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(t.table), "화면");
      return { buf: new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer), rows: t.lines, name: "화면 표", screen: true };
    } catch (e2) {
      why = (e2 as Error).message;
      // 과정 기록에도 까닭 · 읽은 표 모양 (값 없이) — 수집 기록 줄은 길면 잘려서 (2026-12-15)
      say(`  화면 표로 못 읽음 — ${mask(why).replace(/ — 다 안 읽혔을 수 있어 안 씀$/, "")}${EXCEL_FALLBACK ? " — 엑셀을 한 번 눌러 봄" : ""}`);
      if (g) say(`  읽은 표 (값 없이): ${gridInfo(g)}`);
      say(`  화면 표 모양 (값 없이): ${await this.sheetShape(mf)}`);
      // 엑셀은 누르지 않음 — 다시 로그인해도 같으니 막힘으로 (그 매장만 실패 · 다음 차례에 다시)
      if (!EXCEL_FALLBACK) throw new OkposExcelBlocked(mask(why), "screen");
    }
    // 2) 화면 표가 안 맞을 때만 엑셀 — 안내 창이 뜨면 바로, 안 뜨면 45초 기다림
    const dl = this.page.waitForEvent("download", { timeout: EXCEL_WAIT_MS });
    dl.catch(() => {}); // 막힘 안내가 먼저 오면 이 기다림은 버림
    let onDialog: ((d: Dialog) => void) | undefined;
    const blocked = new Promise<never>((_, no) => {
      onDialog = (d) => {
        if (EXCEL_BLOCKED.test(d.message())) no(new OkposExcelBlocked());
      };
      this.page.on("dialog", onDialog);
    });
    blocked.catch(() => {});
    let d: Awaited<typeof dl>;
    try {
      await mf.evaluate(`doAction("excel", 1)`);
      d = await Promise.race([dl, blocked]);
    } catch (e) {
      const nofile = !isExcelBlocked(e) && (e as Error | undefined)?.name === "TimeoutError";
      if (!isExcelBlocked(e) && !nofile) throw e;
      if (nofile) say(`  엑셀 파일도 ${EXCEL_WAIT_MS / 1000}초 안에 안 옴 (안내 창 없음)`);
      throw new OkposExcelBlocked(mask(why), nofile ? "nofile" : "notice");
    } finally {
      if (onDialog) this.page.off("dialog", onDialog);
    }
    const path = await d.path();
    if (!path) throw new Error("엑셀 파일을 못 받음");
    return { buf: new Uint8Array(await readFile(path)), rows, name: d.suggestedFilename() };
  }

  /** 조회한 화면 표 글자 그대로 — 머리 줄 · 줄 · 합계 줄 · 조회일자 (값은 기록에 남기지 않음, 메모리에서만 엑셀 모양으로)
      줄은 머리 아래 ~ LastRow 까지만 읽음 — 진짜 OK포스 표는 표 밖 줄을 물으면 빈 글자가 아닌 엉뚱한 값을 돌려줘
      줄로 더해지면 합계가 어긋났음 (2026-12-15 17:00 · 17:15 칸: 카페 · 키즈 모두 '합계 줄과 다름'). 합계 줄은 표 안(진짜 OK포스 —
      끝줄이 합계)에서 찾고, 없을 때만 바로 아래 두 줄에서 '합계'가 든 줄만 · 그다음 GetSumText. 숫자 칸 글자가 비면 값(GetCellValue)으로 */
  async readGrid(mf: Frame): Promise<GridRead> {
    return (await mf.evaluate(`(() => {
      const s = mySheet1;
      const call = (n, ...a) => { try { return typeof s[n] === "function" ? s[n](...a) : undefined; } catch (e) { return undefined; } };
      const hr = Number(call("HeaderRows") ?? call("GetHeaderRows") ?? 1) || 1;
      const lc = Number(call("LastCol")) || 0;
      const rc = Number(call("RowCount")) || 0;
      const lr = Number(call("LastRow"));
      const last = Number.isFinite(lr) && lr >= hr - 1 ? lr : hr - 1 + rc;
      const str = (v) => (v == null ? "" : String(v));
      const heads = []; for (let r = 0; r < hr; r++) { const h = []; for (let c = 0; c <= lc; c++) h.push(str(call("GetCellText", r, c))); heads.push(h); }
      // 글자가 비면 값(GetCellValue)으로 — 숫자 칸(수량 · 금액)만. 영수증번호 · 시각처럼 합쳐 보이는 칸은 비면 위 줄 값으로 채움(gridTable —
      // 값 모양이 달라질 수 있어: 0170 → 170). 다만 상품명 글자까지 빈 줄(화면에 아직 안 그린 줄)은 그 줄 칸 모두 값으로
      const hn = (c) => heads.map((x) => x[c] || "").join(" ").replace(/\\s+/g, "");
      const numCol = []; let nameCol = -1;
      for (let c = 0; c <= lc; c++) { const h = hn(c); numCol.push(/수량|매출|할인액|가액|부가세/.test(h)); if (nameCol < 0 && /상품명/.test(h)) nameCol = c; }
      const row = (r) => {
        const t = []; for (let c = 0; c <= lc; c++) t.push(str(call("GetCellText", r, c)));
        const blank = nameCol >= 0 && !t[nameCol].trim() && !!str(call("GetCellValue", r, nameCol)).trim();
        return t.map((v, c) => (v.trim() || !(blank || numCol[c]) ? v : str(call("GetCellValue", r, c))));
      };
      const isSum = (x) => /합\\s*계/.test(x.slice(0, 5).join(" "));
      const rows = []; let sum = null; let sumAt = "none"; let sub = 0;
      for (let r = hr; r <= last; r++) {
        const x = row(r);
        if (isSum(x)) { sum = x; sumAt = r === last ? "end" : "in"; continue; }
        if (/소\\s*계/.test(x.slice(0, 5).join(" "))) { sub++; continue; }
        if (x.some((v) => v.trim())) rows.push(x);
      }
      if (!sum) for (let r = last + 1; r <= last + 2 && !sum; r++) { const x = row(r); if (isSum(x)) { sum = x; sumAt = "below"; } }
      if (!sum && typeof s.GetSumText === "function") { const x = []; for (let c = 0; c <= lc; c++) { let v = ""; try { v = String(s.GetSumText(0, c) ?? ""); } catch (e) {} x.push(v); } if (x.some((v) => v.trim())) { sum = x; sumAt = "sumtext"; } }
      const d = document.getElementById("date1");
      return { heads, rows, sum, date: d ? String(d.value) : "", info: { hr, lastRow: last, rowCount: rc, sumAt, sub } };
    })()`)) as GridRead;
  }

  /** 조회한 표의 모양만 (머리 줄 이름 · 칸 수 · 줄 수 · 끝줄 합계 · 조회 방식 — 값은 읽지 않음).
      엑셀이 막혔을 때 화면 표를 대신 읽을 수 있을지 나중에 정하려고 기록에 남김 */
  async sheetShape(mf: Frame): Promise<string> {
    const r = await mf
      .evaluate(
        `(() => {
      const s = mySheet1;
      const call = (n, ...a) => (typeof s[n] === "function" ? s[n](...a) : undefined);
      const hr = Number(call("HeaderRows") ?? call("GetHeaderRows") ?? 1) || 1;
      const lc = Number(call("LastCol")) || 0;
      const heads = [];
      for (let r = 0; r < Math.min(hr, 3); r++) { const row = []; for (let c = 0; c <= lc; c++) row.push(String(call("GetCellText", r, c) ?? "")); heads.push(row.join("|")); }
      const last = Number(call("LastRow")) || 0;
      const tail = String(call("GetCellText", last, 0) ?? "") + String(call("GetCellText", last, 1) ?? "");
      const mode = call("GetSearchMode") ?? s.SearchMode ?? "?";
      return { hr, cols: lc + 1, rows: Number(call("RowCount")) || 0, sum: /합계/.test(tail), mode: String(mode), heads };
    })()`,
      )
      .catch((e: Error) => ({ err: e.message }));
    if (r && typeof r === "object" && "err" in r) return `표 모양을 못 읽음 (${mask(String(r.err))})`;
    const x = r as { hr: number; cols: number; rows: number; sum: boolean; mode: string; heads: string[] };
    return [`머리 ${x.hr}줄 · 칸 ${x.cols}개 · 줄 ${x.rows > 999 ? "1000 넘음" : x.rows}개 · 끝줄 합계 ${x.sum ? "있음" : "없음"} · 조회 방식 ${mask(x.mode)}`, ...x.heads.map((h, i) => `머리 ${i + 1}: ${mask(h).slice(0, 200)}`)].join(" / ");
  }
}

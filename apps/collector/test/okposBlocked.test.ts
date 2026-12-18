/* OK포스가 '서버 작업으로 엑셀 다운로드를 잠시 제한' 안내 창을 띄울 때 (2026-12-15 — 낮부터 엑셀을 누르면 이 창만 뜨고 파일이 안 와
   15분 칸마다 90초씩 헛기다리고 다시 로그인해 칸 하나에 7분이 걸렸음)
   → 바로 알아보고, 엑셀 대신 조회한 화면 표를 읽음 (사장님 2026-12-15 — 합계 줄과 줄마다 더한 값이 딱 맞을 때만)
   가짜 영수증별매출상세현황 화면 — 진짜 크롬. 진짜 계정 · 매출 없음 (지어낸 상품 · 금액) */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { chromium, type Frame } from "playwright";
import { parseReceiptSheet } from "@report/core";
import { EXCEL_BLOCKED, EXCEL_WAIT_MS, gridTable, isExcelBlocked, isLoginRefused, LOGIN_REFUSED_ALERT, Okpos, OkposExcelBlocked, readRows, setExcelFallback, setExcelWait } from "../src/okpos";

const MSG = "서버 작업으로 인해 엑셀 다운로드를 잠시 제한하고 있습니다. 작업 완료 후 정상적으로 열릴 예정이니 양해 부탁드립니다. 불편을 드려 죄송합니다.";
const DAY = "2026-12-15";

/* 화면 표 — 보내 주신 화면 모양: 한 영수증 여러 줄은 포스번호 · 영수증번호 · 구분 · 시각 칸이 합쳐져 아래 줄은 빈칸 */
const HEAD = ["포스번호", "영수증번호", "구분", "테이블명", "최초주문", "결제시각", "상품코드", "바코드", "상품명", "수량", "총매출액", "할인액", "실매출액"];
const ROWS = [
  ["02", "0005", "매출", "", "15:09:49", "15:09:51", "000540", "", "우유모닝빵", "1", "3,500", "0", "3,500"],
  ["", "", "", "", "", "", "000096", "", "[ICE] 아메리카노", "1", "4,500", "0", "4,500"],
  ["02", "0006", "매출", "", "15:14:26", "15:14:27", "000705", "", "수제돈까스", "1", "16,000", "1,000", "15,000"],
  ["", "", "", "", "", "", "000096", "", "[ICE] 아메리카노", "2", "9,000", "0", "9,000"],
  ["02", "0007", "반품", "", "15:31:54", "15:31:55", "000773", "", "갈릭바게트볼", "-1", "-5,000", "0", "-5,000"],
];
const SUM = ["합계", "", "", "", "", "", "", "", "", "4", "28,000", "1,000", "27,000"];
/** 값(GetCellValue) — 줄마다 값이 있고 영수증번호는 앞 0 이 빠진 숫자 · 금액은 쉼표 없음 (?numval=1) */
const VALS = ROWS.reduce<string[][]>((acc, r) => {
  const prev = acc[acc.length - 1];
  const x = r.map((v, c) => (v === "" && prev && c <= 5 ? prev[c] : v.replace(/,/g, "")));
  acc.push(x);
  return acc;
}, []).map((r) => r.map((v, c) => (c === 1 ? String(Number(v)) : v)));

describe("엑셀 막힘 안내 알아보기", () => {
  it("OK포스 안내 글 · 띄어쓰기가 달라도 알아봄, 다른 알림은 아님", () => {
    expect(EXCEL_BLOCKED.test(MSG)).toBe(true);
    expect(EXCEL_BLOCKED.test("엑셀다운로드를 제한합니다")).toBe(true);
    expect(EXCEL_BLOCKED.test("엑셀 출력할 자료가 없습니다.")).toBe(false);
    expect(EXCEL_BLOCKED.test("조회되었습니다.")).toBe(false);
  });
  it("오류 이름으로도 알아봄 (다른 꾸러미에서 옮겨 와 instanceof 가 안 될 때)", () => {
    expect(isExcelBlocked(new OkposExcelBlocked())).toBe(true);
    const e = new Error("x");
    e.name = "OkposExcelBlocked";
    expect(isExcelBlocked(e)).toBe(true);
    expect(isExcelBlocked(new Error("90초 안에 안 끝남"))).toBe(false);
    expect(isExcelBlocked(undefined)).toBe(false);
  });
});

describe("로그인 거절 안내 알아보기 (2026-12-18 — 계정 잠김)", () => {
  it("잠김 · 비밀번호 틀림 · 로그인 실패 · 접속 제한은 거절, 엑셀 제한 · 잠시 기다림 · 공지는 아님", () => {
    for (const m of ["비밀번호를 5회 이상 잘못 입력하여 계정이 잠겼습니다.", "계정 잠금 상태입니다. 고객센터로 문의하세요.", "아이디 또는 비밀번호가 일치하지 않습니다.", "비밀번호가 틀렸습니다. (3/5)", "로그인에 실패하였습니다.", "접속이 제한된 계정입니다."])
      expect(LOGIN_REFUSED_ALERT.test(m)).toBe(true);
    for (const m of [MSG, "잠시만 기다려 주세요.", "조회되었습니다.", "12월 정기 점검 안내"]) expect(LOGIN_REFUSED_ALERT.test(m)).toBe(false);
  });
  it("거절 오류인지 — '로그인 안 됨'으로 시작하는 글만", () => {
    expect(isLoginRefused(new Error("로그인 안 됨 — 아이디 · 비밀번호를 확인해 주세요"))).toBe(true);
    expect(isLoginRefused(new Error("로그인 화면을 못 엶 (503)"))).toBe(false);
    expect(isLoginRefused(undefined)).toBe(false);
  });
});

describe("화면 표 → 엑셀과 같은 행 × 칸 (gridTable)", () => {
  const g = (over: Partial<Parameters<typeof gridTable>[0]> = {}) => ({ heads: [HEAD], rows: ROWS, sum: SUM, date: DAY, ...over });
  it("합쳐진 칸은 위 줄 값으로 채우고, 영수증 엑셀 읽기 규칙 그대로 읽힘 · 합계 일치", () => {
    const t = gridTable(g(), DAY);
    expect(t.lines).toBe(5);
    const sheet = parseReceiptSheet(t.table);
    expect(sheet.from).toBe(DAY);
    expect(sheet.to).toBe(DAY);
    expect(sheet.lines).toHaveLength(5);
    expect(sheet.lines[1]).toMatchObject({ pos: "02", receipt: "0005", refund: false, time: "15:09:49", name: "[ICE] 아메리카노", qty: 1, net: 4500 });
    expect(sheet.lines[3]).toMatchObject({ receipt: "0006", qty: 2, gross: 9000, net: 9000 });
    expect(sheet.lines[4]).toMatchObject({ receipt: "0007", refund: true, qty: -1, net: -5000 });
    expect(sheet.sheetNet).toBe(27000);
    expect(sheet.sheetQty).toBe(4);
    expect(sheet.lines.reduce((t, l) => t + l.net, 0)).toBe(27000);
  });
  it("머리가 두 줄(위는 묶음 이름)이어도 아래 줄 칸 이름으로", () => {
    const top = HEAD.map((h) => (["총매출액", "할인액", "실매출액"].includes(h) ? "금액" : h));
    expect(gridTable(g({ heads: [top, HEAD] }), DAY).lines).toBe(5);
  });
  it("합계 줄과 다르면(다 안 읽힘) 안 씀 — 수량 · 실매출 · 총매출 · 할인 모두 견줌", () => {
    expect(() => gridTable(g({ rows: ROWS.slice(0, 4) }), DAY)).toThrow(/합계 줄과 다름 \(수량 다름\(줄 합이 큼\) · 실매출 다름\(줄 합이 큼\) · 총매출 다름\(줄 합이 큼\) · 할인 같음\)/);
    const sum = SUM.map((v, i) => (i === 10 ? "28,100" : v)); // 총매출만 다름
    expect(() => gridTable(g({ sum }), DAY)).toThrow(/총매출 다름/);
  });
  it("포스 1 · 2 영수증번호가 각각 0001 부터 — 포스번호 칸이 합쳐져 비어도 포스마다 따로 짝", () => {
    const rows = [
      ["01", "0170", "매출", "", "16:15:21", "16:15:22", "000726", "", "빵가", "1", "6,200", "0", "6,200"],
      ["", "", "", "", "", "", "000801", "", "빵나", "1", "5,300", "0", "5,300"],
      ["", "0171", "매출", "", "16:15:58", "16:15:58", "000040", "", "음료가", "1", "7,000", "0", "7,000"],
      ["", "", "", "", "", "", "000105", "", "테이크아웃", "1", "0", "0", "0"],
      ["02", "0001", "매출", "", "12:25:05", "12:25:06", "000745", "", "음료나", "2", "13,000", "0", "13,000"],
      ["", "0002", "매출", "", "13:05:08", "13:05:09", "000039", "", "음료다", "1", "6,500", "0", "6,500"],
    ];
    const sum = ["합계", "", "", "", "", "", "", "", "", "7", "38,000", "0", "38,000"];
    const sheet = parseReceiptSheet(gridTable(g({ rows, sum }), DAY).table);
    expect(sheet.lines.map((l) => `${l.pos}-${l.receipt}`)).toEqual(["01-0170", "01-0170", "01-0171", "01-0171", "02-0001", "02-0002"]);
    expect(sheet.lines[3].time).toBe("16:15:58");
  });
  it("반품은 뺌 — 화면이 반품 줄을 양수로 보여도 합계 줄에 맞으면 음수로", () => {
    const rows = ROWS.map((r) => (r[2] === "반품" ? r.map((v) => v.replace(/^-/, "")) : r));
    const sheet = parseReceiptSheet(gridTable(g({ rows }), DAY).table);
    expect(sheet.lines[4]).toMatchObject({ refund: true, qty: -1, gross: -5000, net: -5000 });
    expect(sheet.lines.reduce((t, l) => t + l.net, 0)).toBe(27000);
  });
  it("상품명이 빈 금액 줄도 엑셀처럼 셈 (버리면 합계가 어긋남) · 금액도 없는 빈 줄만 버림", () => {
    const rows = [...ROWS, ["02", "0008", "매출", "", "16:00:00", "16:00:01", "", "", "", "1", "1,000", "0", "1,000"], ["", "", "", "", "", "", "", "", "", "", "", "", ""]];
    const sum = ["합계", "", "", "", "", "", "", "", "", "5", "29,000", "1,000", "28,000"];
    expect(gridTable(g({ rows, sum }), DAY).lines).toBe(6);
  });
  it("값으로 채워져 앞 0 이 빠진 영수증번호는 같은 자리 수로", () => {
    const rows = ROWS.map((r, i) => (i === 2 ? r.map((v, c) => (c === 1 ? "6" : v)) : r));
    const t = gridTable(g({ rows }), DAY);
    expect(parseReceiptSheet(t.table).lines.map((l) => l.receipt)).toEqual(["0005", "0005", "0006", "0006", "0007"]);
  });
  it("합계 줄이 없으면 다 읽었는지 몰라 안 씀", () => {
    expect(() => gridTable(g({ sum: null }), DAY)).toThrow(/합계 줄이 없어/);
  });
  it("화면 조회일자가 다르면 안 씀", () => {
    expect(() => gridTable(g({ date: "2026-12-14" }), DAY)).toThrow(/조회일자가 요청한 날과 다름/);
  });
  it("꼭 있어야 하는 칸이 없으면 칸 이름만 남김", () => {
    const head = HEAD.map((h) => (h === "실매출액" ? "판매금액" : h));
    expect(() => gridTable(g({ heads: [head] }), DAY)).toThrow(/실매출액 칸이 없음/);
  });
});

/* 가짜 화면 — 조회(fnSearch)는 0.1초 뒤 끝, 엑셀(doAction)은 ?mode 에 따라 안내 창 · 파일 · 다른 알림 뒤 파일
   표(mySheet1): 머리 0번 줄 · 줄 1 ~ n · 합계 줄은 ?sum=in(LastRow 안) · after(LastRow 바로 아래) · none · bad(합계가 다름)
   ?junk=1 — 진짜 OK포스처럼 표 밖 줄을 물으면 빈 글자가 아닌 -1 (2026-12-15 17:00 · 17:15 칸이 이것 때문에 '합계 줄과 다름')
   ?lazy=1 — 4번째 줄부터는 글자(GetCellText)가 비고 값(GetCellValue)만 있음 · ?empty=1 — 영수증 없이 합계 줄(0)만 */
const PAGE = `<!doctype html><meta charset="utf-8"><body>
<input id="date1">
<script>
  const q = new URLSearchParams(location.search);
  const mode = q.get("mode"), sumAt = q.get("sum") || "in", junk = q.get("junk") === "1", lazy = q.get("lazy") === "1", empty = q.get("empty") === "1", numval = q.get("numval") === "1";
  const VALS = ${JSON.stringify(VALS)};
  const HEAD = ${JSON.stringify(HEAD)};
  const ROWS = empty ? [] : ${JSON.stringify(ROWS)};
  const SUM = empty ? HEAD.map((h, i) => (i === 0 ? "합계" : /수량|매출|할인/.test(h) ? "0" : "")) : sumAt === "bad" ? ${JSON.stringify(SUM.map((v, i) => (i === 12 ? "30,000" : v)))} : ${JSON.stringify(SUM)};
  const n = ROWS.length;
  const last = sumAt === "after" || sumAt === "none" ? n : n + 1;
  const out = (r, c) => (junk ? -1 : undefined);
  const cell = (r, c) => (r === 0 ? HEAD[c] : r <= n ? ROWS[r - 1][c] : r === n + 1 && sumAt !== "none" ? SUM[c] : undefined);
  var mySheet1 = {
    RowCount: () => (empty ? 1 : n), HeaderRows: () => 1, LastCol: () => HEAD.length - 1,
    LastRow: () => last,
    GetCellText: (r, c) => (r > last && !(sumAt === "after" && r === n + 1) ? out(r, c) : lazy && r > 3 && r <= n ? "" : cell(r, c)),
    GetCellValue: (r, c) => (r > last && !(sumAt === "after" && r === n + 1) ? out(r, c) : r >= 1 && r <= n ? (numval ? VALS[r - 1][c] : String(cell(r, c)).replace(/,/g, "")) : cell(r, c)),
  };
  function fnSearch() { setTimeout(() => window.mySheet1_OnSearchEnd && window.mySheet1_OnSearchEnd(), 100); }
  function file() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["가짜"], { type: "application/vnd.ms-excel" }));
    a.download = "receipt.xls";
    document.body.appendChild(a); a.click();
  }
  function doAction() {
    if (mode === "blocked") setTimeout(() => alert(${JSON.stringify(MSG)}), 200);
    else if (mode === "blocked-now") alert(${JSON.stringify(MSG)});
    else if (mode === "other") { alert("조회 조건을 확인했습니다."); setTimeout(file, 300); }
    else if (mode === "nofile") {} // 2026-12-17 17:30 ~ — 안내 창 없이 파일만 안 옴
    else if (mode === "popup") window.open("/sale/excelDown.jsp?shop=1234567", "_blank"); // 새 창만 뜨고 파일은 안 옴
    else setTimeout(file, 300);
  }
</script>`;

const CHROME = ["/opt/pw-browsers/chromium-1243/chrome-linux64/chrome", chromium.executablePath()].find((p) => p && existsSync(p));
describe.skipIf(!CHROME)("가짜 OK포스 — 리스트만 (기본 · 엑셀은 누르지 않음, 사장님 2026-12-18)", () => {
  async function open<T>(query: string, go: (ok: Okpos, mf: Frame, log: string[]) => Promise<T>) {
    const orig = chromium.launch.bind(chromium);
    (chromium as any).launch = (o: any = {}) => orig({ ...o, executablePath: CHROME });
    const ok = await Okpos.open();
    (chromium as any).launch = orig;
    const page = (ok as any).page;
    await page.context().route(/nice\.okpos\.co\.kr/, (route: any) => route.fulfill({ contentType: "text/html", body: PAGE }));
    const log: string[] = [];
    const say0 = console.log;
    console.log = (...xs: unknown[]) => void log.push(xs.join(" "));
    try {
      await page.goto(`https://nice.okpos.co.kr/sale/receipt.jsp?${query}`);
      return await go(ok, page.mainFrame(), log);
    } finally {
      console.log = say0;
      await ok.close();
    }
  }
  it("리스트가 합계 줄과 맞으면 그대로 — 엑셀이 열려 있어도 누르지 않음", async () => {
    await open("mode=ok&sum=in&junk=1", async (ok, mf, log) => {
      const d = await ok.download(mf, DAY, { allowEmpty: true });
      expect(d).toMatchObject({ screen: true, rows: 5 });
      expect(parseReceiptSheet(readRows(d.buf)).sheetNet).toBe(27000);
      expect(log.some((l) => /엑셀/.test(l))).toBe(false);
    });
  }, 30_000);
  it("리스트가 합계 줄과 안 맞으면 엑셀을 누르지 않고 바로 막힘(다시 로그인 안 함) — '조회 리스트를 못 읽음 · 다음 차례에 다시'", async () => {
    await open("mode=ok&sum=bad", async (ok, mf, log) => {
      const t0 = Date.now();
      const e = await ok.download(mf, DAY).then(
        () => null,
        (x) => x,
      );
      expect(Date.now() - t0).toBeLessThan(10_000);
      expect(isExcelBlocked(e)).toBe(true);
      expect(String(e.message)).toMatch(/^OK포스 조회 리스트\(화면 표\)를 못 읽음 — .*합계 줄과 다름.* \(엑셀은 나이스정보통신이 막아 둬 쓰지 않음\) — 다음 차례에 다시 읽음$/);
      expect(log.some((l) => /엑셀을 한 번 눌러 봄/.test(l))).toBe(false);
      expect(log.some((l) => l.startsWith("[알림창]"))).toBe(false);
    });
  }, 30_000);
});

describe.skipIf(!CHROME)("가짜 OK포스 — 엑셀 막힘 (진짜 크롬 · 엑셀 눌러 보기를 켠 시험)", () => {
  beforeEach(() => setExcelFallback(true));
  afterEach(() => setExcelFallback(false));
  async function withOkpos<T>(query: string, go: (ok: Okpos, mf: Frame, log: string[]) => Promise<T>) {
    const orig = chromium.launch.bind(chromium);
    (chromium as any).launch = (o: any = {}) => orig({ ...o, executablePath: CHROME });
    const ok = await Okpos.open();
    (chromium as any).launch = orig;
    const page = (ok as any).page;
    await page.context().route(/nice\.okpos\.co\.kr/, (route: any) => route.fulfill({ contentType: "text/html", body: PAGE }));
    const log: string[] = [];
    const say0 = console.log;
    console.log = (...xs: unknown[]) => void log.push(xs.join(" "));
    try {
      await page.goto(`https://nice.okpos.co.kr/sale/receipt.jsp?${query}`);
      return await go(ok, page.mainFrame(), log);
    } finally {
      console.log = say0;
      await ok.close();
    }
  }
  /** 기록에 상품 이름 · 금액이 없어야 함 */
  const noValues = (log: string[]) => {
    const all = log.join("\n");
    for (const v of ["수제돈까스", "아메리카노", "27,000", "15,000", "4,500"]) expect(all).not.toContain(v);
  };

  for (const sum of ["in", "after"])
    it(`엑셀을 누르지 않고 조회한 화면 표를 바로 읽음 (합계 줄 ${sum === "in" ? "마지막 줄 안" : "바로 아래"}) — 2026-12-18 사장님`, async () => {
      await withOkpos(`mode=blocked&sum=${sum}`, async (ok, mf, log) => {
        const t0 = Date.now();
        const d = await ok.download(mf, DAY, { allowEmpty: true });
        expect(Date.now() - t0).toBeLessThan(10_000);
        expect(d.screen).toBe(true);
        expect(d.rows).toBe(5);
        const sheet = parseReceiptSheet(readRows(d.buf));
        expect(sheet.from).toBe(DAY);
        expect(sheet.lines).toHaveLength(5);
        expect(sheet.lines[3]).toMatchObject({ pos: "02", receipt: "0006", time: "15:14:26", qty: 2, net: 9000 });
        expect(sheet.sheetNet).toBe(27000);
        expect(log.some((l) => /화면 표로 읽음 — 줄 5개 · 합계 줄과 일치/.test(l))).toBe(true);
        expect(log.some((l) => l.startsWith("[알림창]"))).toBe(false); // 엑셀을 누르지 않았음
        noValues(log);
      });
    }, 30_000);

  it("진짜 OK포스처럼 표 밖 줄이 -1 을 돌려줘도 표 안 줄만 — 합계 줄과 일치 (2026-12-15 17:15 칸)", async () => {
    await withOkpos("mode=blocked&sum=in&junk=1", async (ok, mf, log) => {
      const d = await ok.download(mf, DAY, { allowEmpty: true });
      expect(d.screen).toBe(true);
      expect(d.rows).toBe(5);
      const sheet = parseReceiptSheet(readRows(d.buf));
      expect(sheet.lines).toHaveLength(5);
      expect(sheet.sheetNet).toBe(27000);
      expect(log.some((l) => /줄 5개 · 합계 줄과 일치 \(머리 1줄 · 마지막 줄 6 · 줄 수 5 · 읽은 줄 5 · 합계 줄 끝줄\)/.test(l))).toBe(true);
      noValues(log);
    });
  }, 30_000);

  it("합계 줄이 표 바로 아래여도 표 밖 -1 줄은 줄로 안 셈", async () => {
    await withOkpos("mode=blocked&sum=after&junk=1", async (ok, mf) => {
      const d = await ok.download(mf, DAY);
      expect(d.rows).toBe(5);
      expect(parseReceiptSheet(readRows(d.buf)).sheetNet).toBe(27000);
    });
  }, 30_000);

  it("화면 글자가 비어 있는 줄은 값(GetCellValue)으로 — 합계 줄과 일치", async () => {
    await withOkpos("mode=blocked&sum=in&junk=1&lazy=1", async (ok, mf) => {
      const d = await ok.download(mf, DAY);
      const sheet = parseReceiptSheet(readRows(d.buf));
      expect(sheet.lines).toHaveLength(5);
      expect(sheet.lines[3]).toMatchObject({ pos: "02", receipt: "0006", qty: 2, net: 9000 });
      expect(sheet.sheetNet).toBe(27000);
    });
  }, 30_000);

  it("합쳐 보여 빈 영수증번호 칸은 값(앞 0 빠짐)이 아니라 위 줄 글자로 — 포스 · 영수증 짝 그대로", async () => {
    await withOkpos("mode=blocked&sum=in&junk=1&numval=1", async (ok, mf) => {
      const sheet = parseReceiptSheet(readRows((await ok.download(mf, DAY)).buf));
      expect(sheet.lines.map((l) => l.receipt)).toEqual(["0005", "0005", "0006", "0006", "0007"]);
      expect(sheet.sheetNet).toBe(27000);
    });
  }, 30_000);

  it("화면에 아직 안 그린 줄(글자가 모두 빔)은 그 줄 값으로 — 영수증번호도", async () => {
    await withOkpos("mode=blocked&sum=in&junk=1&lazy=1&numval=1", async (ok, mf) => {
      const sheet = parseReceiptSheet(readRows((await ok.download(mf, DAY)).buf));
      expect(sheet.lines).toHaveLength(5);
      expect(sheet.lines.map((l) => l.receipt)).toEqual(["0005", "0005", "0006", "0006", "0007"]);
      expect(sheet.sheetNet).toBe(27000);
    });
  }, 30_000);

  it("영수증 없이 합계 줄(0)만 있으면 — 키즈 마감 전 · 아침 확정(allowEmpty)은 0줄, 카페는 실패", async () => {
    await withOkpos("mode=blocked&empty=1&junk=1", async (ok, mf, log) => {
      const d = await ok.download(mf, DAY, { allowEmpty: true });
      expect(d).toMatchObject({ rows: 0, screen: true });
      expect(log.some((l) => /영수증 없음 \(합계 0\)/.test(l))).toBe(true);
      await expect(ok.download(mf, DAY)).rejects.toThrow(/화면 표로도 못 읽음 — 화면 표에 영수증이 없음/);
    });
  }, 30_000);

  it("엑셀을 누르자마자(같은 순간) 안내 창이 떠도 화면 표로", async () => {
    await withOkpos("mode=blocked-now", async (ok, mf) => {
      const d = await ok.download(mf, DAY);
      expect(d.screen).toBe(true);
      expect(d.rows).toBe(5);
    });
  }, 30_000);

  for (const [sum, why] of [
    ["bad", /합계 줄과 다름/],
    ["none", /합계 줄이 없어/],
  ] as const)
    it(`화면 표 합계가 ${sum === "bad" ? "안 맞으면" : "없으면"} 쓰지 않고 바로 멈춤 · 표 모양만 기록`, async () => {
      await withOkpos(`mode=blocked&sum=${sum}`, async (ok, mf, log) => {
        const t0 = Date.now();
        const e = await ok.download(mf, DAY).then(
          () => null,
          (x) => x,
        );
        expect(isExcelBlocked(e)).toBe(true);
        expect(Date.now() - t0).toBeLessThan(10_000);
        expect(String(e.message)).toMatch(/엑셀 다운로드를 잠시 막아 둠/);
        expect(String(e.message)).toMatch(why);
        expect(log.some((l) => l.includes("화면 표로 못 읽음 — "))).toBe(true);
        if (sum === "bad") expect(log.some((l) => /합계 줄과 다름 \(수량 같음 · 실매출 다름\(줄 합이 작음\)/.test(l) && !/다 안 읽혔을/.test(l))).toBe(true);
        const shape = log.find((l) => l.includes("화면 표 모양")) || "";
        expect(shape).toMatch(/머리 1줄 · 칸 13개 · 줄 5개/);
        expect(shape).toMatch(/포스번호\|영수증번호\|구분/);
        noValues(log);
      });
    }, 30_000);

  /* 안내 창 없이 엑셀 파일만 안 올 때 (2026-12-17 17:30 ~ 12-18 — 카페 · 키즈 모두 '다운로드 기다림 시간 초과'로 마감 전 · 밤 마감 실패)
     → 기다리는 시간이 지나면 같은 화면 표 길로 (합계 줄과 딱 맞을 때만). 시험은 기다림을 1.5초로 */
  const quick = async (go: () => Promise<void>) => {
    const was = EXCEL_WAIT_MS;
    setExcelWait(1500);
    try {
      await go();
    } finally {
      setExcelWait(was);
    }
  };
  it("엑셀이 안 오는 날(2026-12-17 17:30 ~)도 기다리지 않음 — 화면 표가 맞으면 엑셀을 누르지 않으니 바로", async () => {
    await withOkpos("mode=nofile&sum=in&junk=1", async (ok, mf, log) => {
      const t0 = Date.now();
      const d = await ok.download(mf, DAY, { allowEmpty: true });
      expect(Date.now() - t0).toBeLessThan(10_000);
      expect(d.screen).toBe(true);
      expect(d.rows).toBe(5);
      const sheet = parseReceiptSheet(readRows(d.buf));
      expect(sheet.lines).toHaveLength(5);
      expect(sheet.sheetNet).toBe(27000);
      expect(log.some((l) => /엑셀 파일/.test(l))).toBe(false);
      noValues(log);
    });
  }, 30_000);
  it("파일이 안 오고 화면 표 합계도 안 맞으면 쓰지 않음 — 까닭에 '파일이 안 옴' · 다시 로그인하지 않게 막힘으로", async () => {
    await quick(() =>
      withOkpos("mode=nofile&sum=bad", async (ok, mf, log) => {
        const e = await ok.download(mf, DAY).then(
          () => null,
          (x) => x,
        );
        expect(isExcelBlocked(e)).toBe(true);
        expect(String(e.message)).toMatch(/엑셀 파일이 1\.5초 안에 안 옴 \(안내 창 없음\) · 화면 표로도 못 읽음 — .*합계 줄과 다름/);
        expect(log.some((l) => /화면 표로 못 읽음 — .* — 엑셀을 한 번 눌러 봄/.test(l))).toBe(true);
        expect(log.some((l) => /엑셀 파일도 1\.5초 안에 안 옴/.test(l))).toBe(true);
      }),
    );
  }, 30_000);
  it("(화면 표가 안 맞아) 누른 엑셀이 새 창으로 열리면 주소(숫자 가림)를 기록하고 닫음 · 파일이 안 오면 막힘으로", async () => {
    await quick(() =>
      withOkpos("mode=popup&sum=bad", async (ok, mf, log) => {
        await expect(ok.download(mf, DAY)).rejects.toThrow(/엑셀 파일이 1\.5초 안에 안 옴/);
        const line = log.find((l) => l.startsWith("[새 창]")) || "";
        expect(line).toMatch(/excelDown\.jsp — 닫음/);
        expect(line).not.toContain("1234567");
      }),
    );
  }, 30_000);

  /* 가짜 로그인 화면 — ?lock=1 이면 [로그인]에 잠김 안내 창만 뜨고 로그인 화면 그대로 · ?notice=1 이면 안내 창 뒤 '매출관리' 화면으로 */
  const LOGIN_PAGE = `<!doctype html><meta charset="utf-8"><body><input id="user_id"><input id="user_pwd" type="password">
    <img onclick="doSubmit()" alt="로그인"><script>
    const q = new URLSearchParams(location.search);
    function doSubmit() {
      if (q.get("lock") === "1") { alert("비밀번호를 5회 이상 잘못 입력하여 계정이 잠겼습니다."); return; }
      alert("비밀번호를 바꾼 지 90일이 지났습니다. 바꾸시기를 권합니다.");
      document.body.innerHTML = "<a>매출관리</a>";
    }</script>`;
  async function withLogin<T>(query: string, go: (ok: Okpos, log: string[]) => Promise<T>) {
    const orig = chromium.launch.bind(chromium);
    (chromium as any).launch = (o: any = {}) => orig({ ...o, executablePath: CHROME });
    const ok = await Okpos.open();
    (chromium as any).launch = orig;
    const page = (ok as any).page;
    await page.context().route(/nice\.okpos\.co\.kr/, (route: any) => route.fulfill({ contentType: "text/html", body: LOGIN_PAGE }));
    const log: string[] = [];
    const say0 = console.log;
    console.log = (...xs: unknown[]) => void log.push(xs.join(" "));
    // 로그인 화면 주소에 시험 조건을 붙임
    const goto0 = page.goto.bind(page);
    page.goto = (u: string, o: any) => goto0(`${u}?${query}`, o);
    try {
      return await go(ok, log);
    } finally {
      console.log = say0;
      await ok.close();
    }
  }
  it("잠김 안내가 뜨고 로그인 화면 그대로면 '로그인 안 됨 (OK포스 안내: …)' — 거절로 알아봄", async () => {
    await withLogin("lock=1", async (ok) => {
      const e = await ok.login("owner-test", "x").then(
        () => null,
        (x) => x,
      );
      expect(isLoginRefused(e)).toBe(true);
      expect(String(e.message)).toMatch(/^로그인 안 됨 \(OK포스 안내: '비밀번호를 5회 이상 잘못 입력하여 계정이 잠겼습니다\.'\) — .*계정 잠김을 확인해 주세요/);
    });
  }, 40_000);
  it("안내 창이 떠도 로그인이 되면(비밀번호 변경 권유) 거절이 아님", async () => {
    await withLogin("notice=1", async (ok, log) => {
      await ok.login("owner-test", "x");
      expect(log).toContain("로그인 됨");
    });
  }, 40_000);

  it("엑셀이 열려 있어도 화면 표가 맞으면 엑셀을 누르지 않음", async () => {
    await withOkpos("mode=ok", async (ok, mf, log) => {
      const d = await ok.download(mf, DAY);
      expect(d.screen).toBe(true);
      expect(d.rows).toBe(5);
      expect(log.some((l) => /엑셀을 한 번 눌러 봄/.test(l))).toBe(false);
    });
  }, 30_000);
  it("화면 표가 안 맞으면 엑셀을 한 번 눌러 받음 — 풀려 있으면 예전처럼 파일 (다른 알림 창이 먼저 떠도)", async () => {
    for (const mode of ["ok", "other"]) {
      await withOkpos(`mode=${mode}&sum=bad`, async (ok, mf) => {
        const d = await ok.download(mf, DAY);
        expect(d.screen).toBeUndefined();
        expect(d.rows).toBe(5);
        expect(new TextDecoder().decode(d.buf)).toBe("가짜");
      });
    }
  }, 60_000);

  it("한 번 막힌 뒤에도 안내 창 기다림이 남지 않음 — 다음 받기는 그대로 됨", async () => {
    await withOkpos("mode=blocked&sum=none", async (ok, mf) => {
      await expect(ok.download(mf, DAY)).rejects.toThrow(/잠시 막아 둠/);
      const page = (ok as any).page;
      // 막힘이 풀린 것처럼 — 파일을 주는 화면으로
      await page.goto("https://nice.okpos.co.kr/sale/receipt.jsp?mode=ok&sum=none");
      const d = await ok.download(page.mainFrame(), DAY);
      expect(d.screen).toBeUndefined();
      expect(page.listenerCount("dialog")).toBe(1); // Okpos.open 의 알림창 기록만
    });
  }, 30_000);
});

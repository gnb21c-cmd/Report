/* OK포스가 '서버 작업으로 엑셀 다운로드를 잠시 제한' 안내 창을 띄울 때 (2026-12-15 — 낮부터 엑셀을 누르면 이 창만 뜨고 파일이 안 와
   15분 칸마다 90초씩 헛기다리고 다시 로그인해 칸 하나에 7분이 걸렸음)
   → 바로 알아보고, 엑셀 대신 조회한 화면 표를 읽음 (사장님 2026-12-15 — 합계 줄과 줄마다 더한 값이 딱 맞을 때만)
   가짜 영수증별매출상세현황 화면 — 진짜 크롬. 진짜 계정 · 매출 없음 (지어낸 상품 · 금액) */
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { chromium, type Frame } from "playwright";
import { parseReceiptSheet } from "@report/core";
import { EXCEL_BLOCKED, gridTable, isExcelBlocked, Okpos, OkposExcelBlocked, readRows } from "../src/okpos";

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
    expect(() => gridTable(g({ rows: ROWS.slice(0, 4) }), DAY)).toThrow(/합계 줄과 다름 \(수량 다름 · 실매출 다름 · 총매출 다름 · 할인 같음\)/);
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
   표(mySheet1): 머리 0번 줄 · 줄 1 ~ n · 합계 줄은 ?sum=in(LastRow 안) · after(LastRow 바로 아래) · none · bad(합계가 다름) */
const PAGE = `<!doctype html><meta charset="utf-8"><body>
<input id="date1">
<script>
  const q = new URLSearchParams(location.search);
  const mode = q.get("mode"), sumAt = q.get("sum") || "in";
  const HEAD = ${JSON.stringify(HEAD)}, ROWS = ${JSON.stringify(ROWS)};
  const SUM = sumAt === "bad" ? ${JSON.stringify(SUM.map((v, i) => (i === 12 ? "30,000" : v)))} : ${JSON.stringify(SUM)};
  const n = ROWS.length;
  var mySheet1 = {
    RowCount: () => n, HeaderRows: () => 1, LastCol: () => HEAD.length - 1,
    LastRow: () => (sumAt === "after" || sumAt === "none" ? n : n + 1),
    GetCellText: (r, c) => (r === 0 ? HEAD[c] : r <= n ? ROWS[r - 1][c] : r === n + 1 && sumAt !== "none" ? SUM[c] : undefined),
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
    else setTimeout(file, 300);
  }
</script>`;

const CHROME = ["/opt/pw-browsers/chromium-1243/chrome-linux64/chrome", chromium.executablePath()].find((p) => p && existsSync(p));
describe.skipIf(!CHROME)("가짜 OK포스 — 엑셀 막힘 (진짜 크롬)", () => {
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
    it(`안내 창이 뜨면 90초를 기다리지 않고 화면 표로 읽음 (합계 줄 ${sum === "in" ? "마지막 줄 안" : "바로 아래"})`, async () => {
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
        expect(log.some((l) => l.startsWith("[알림창]"))).toBe(true);
        noValues(log);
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
        const shape = log.find((l) => l.includes("화면 표 모양")) || "";
        expect(shape).toMatch(/머리 1줄 · 칸 13개 · 줄 5개/);
        expect(shape).toMatch(/포스번호\|영수증번호\|구분/);
        noValues(log);
      });
    }, 30_000);

  it("막힘이 아니면 예전처럼 파일을 받음 (다른 알림 창이 먼저 떠도)", async () => {
    for (const mode of ["ok", "other"]) {
      await withOkpos(`mode=${mode}`, async (ok, mf) => {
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
      await page.goto("https://nice.okpos.co.kr/sale/receipt.jsp?mode=ok");
      const d = await ok.download(page.mainFrame(), DAY);
      expect(d.screen).toBeUndefined();
      expect(page.listenerCount("dialog")).toBe(1); // Okpos.open 의 알림창 기록만
    });
  }, 30_000);
});

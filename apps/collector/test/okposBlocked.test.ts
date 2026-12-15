/* OK포스가 '서버 작업으로 엑셀 다운로드를 잠시 제한' 안내 창을 띄울 때 (2026-12-15 — 낮부터 엑셀을 누르면 이 창만 뜨고 파일이 안 와
   15분 칸마다 90초씩 헛기다리고 다시 로그인해 칸 하나에 7분이 걸렸음)
   가짜 영수증별매출상세현황 화면 — 진짜 크롬. 진짜 계정 · 매출 없음 */
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { chromium, type Frame } from "playwright";
import { EXCEL_BLOCKED, isExcelBlocked, Okpos, OkposExcelBlocked } from "../src/okpos";

const MSG = "서버 작업으로 인해 엑셀 다운로드를 잠시 제한하고 있습니다. 작업 완료 후 정상적으로 열릴 예정이니 양해 부탁드립니다. 불편을 드려 죄송합니다.";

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

/* 가짜 화면 — 조회(fnSearch)는 0.1초 뒤 끝, 엑셀(doAction)은 ?mode 에 따라 안내 창 · 파일 · 다른 알림 뒤 파일 */
const PAGE = `<!doctype html><meta charset="utf-8"><body>
<input id="date1">
<script>
  const mode = new URLSearchParams(location.search).get("mode");
  const head = ["포스번호", "영수증번호", "구분", "상품명", "수량", "실매출액"];
  var mySheet1 = {
    RowCount: () => 3, HeaderRows: () => 1, LastCol: () => head.length - 1, LastRow: () => 4,
    GetCellText: (r, c) => (r === 0 ? head[c] : r === 4 && c === 0 ? "합계" : "1234567"),
  };
  function fnSearch() { setTimeout(() => window.mySheet1_OnSearchEnd && window.mySheet1_OnSearchEnd(), 100); }
  function file() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["가짜"], { type: "application/vnd.ms-excel" }));
    a.download = "영수증별매출상세현황.xls";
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
  async function withOkpos<T>(mode: string, go: (ok: Okpos, mf: Frame, log: string[]) => Promise<T>) {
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
      await page.goto(`https://nice.okpos.co.kr/sale/receipt.jsp?mode=${mode}`);
      return await go(ok, page.mainFrame(), log);
    } finally {
      console.log = say0;
      await ok.close();
    }
  }

  it("안내 창이 뜨면 90초를 기다리지 않고 바로 멈춤 · 표 모양만 기록 (값 없음)", async () => {
    await withOkpos("blocked", async (ok, mf, log) => {
      const t0 = Date.now();
      const e = await ok.download(mf, "2026-12-15", { allowEmpty: true }).then(
        () => null,
        (x) => x,
      );
      expect(isExcelBlocked(e)).toBe(true);
      expect(Date.now() - t0).toBeLessThan(10_000);
      expect(String(e.message)).toMatch(/엑셀 다운로드를 잠시 막아 둠/);
      const shape = log.find((l) => l.includes("화면 표 모양")) || "";
      expect(shape).toMatch(/머리 1줄 · 칸 6개 · 줄 3개 · 끝줄 합계 있음/);
      expect(shape).toMatch(/포스번호\|영수증번호\|구분\|상품명\|수량\|실매출액/);
      expect(shape).not.toMatch(/1234567/); // 칸 값은 읽지 않음
      expect(log.some((l) => l.startsWith("[알림창]"))).toBe(true);
    });
  }, 30_000);

  it("엑셀을 누르자마자(같은 순간) 안내 창이 떠도 바로 멈춤", async () => {
    await withOkpos("blocked-now", async (ok, mf) => {
      const t0 = Date.now();
      const e = await ok.download(mf, "2026-12-15").then(
        () => null,
        (x) => x,
      );
      expect(isExcelBlocked(e)).toBe(true);
      expect(Date.now() - t0).toBeLessThan(10_000);
    });
  }, 30_000);

  it("막힘이 아니면 예전처럼 파일을 받음 (다른 알림 창이 먼저 떠도)", async () => {
    for (const mode of ["ok", "other"]) {
      await withOkpos(mode, async (ok, mf) => {
        const d = await ok.download(mf, "2026-12-15");
        expect(d.rows).toBe(3);
        expect(new TextDecoder().decode(d.buf)).toBe("가짜");
        expect(typeof d.name).toBe("string");
      });
    }
  }, 60_000);

  it("한 번 막힌 뒤에도 안내 창 기다림이 남지 않음 — 다음 받기는 그대로 됨", async () => {
    await withOkpos("blocked", async (ok, mf) => {
      await expect(ok.download(mf, "2026-12-15")).rejects.toThrow(/잠시 막아 둠/);
      const page = (ok as any).page;
      // 같은 화면에서 막힘이 풀린 것처럼 — 파일을 주는 화면으로
      await page.goto("https://nice.okpos.co.kr/sale/receipt.jsp?mode=ok");
      const d = await ok.download(page.mainFrame(), "2026-12-15");
      expect(d.rows).toBe(3);
      expect(page.listenerCount("dialog")).toBe(1); // Okpos.open 의 알림창 기록만
    });
  }, 30_000);
});

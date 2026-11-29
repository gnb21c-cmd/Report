/* 네이버 예약현황 칸 · 목록 읽기 (2026-11-29 — 그룹웨어 서버의 오늘 실시간 신규방문자)
   가짜 예약현황 화면: 회차 표의 '확정' 칸을 누르면 오른쪽에 예약 카드 목록 — 서버처럼 이름 가운데 · 전화 앞 · 가운데가 *
   카드의 손님 표시: '신규예약'(처음 예약) · '취소 2'(완료 없음) · '완료 3, 취소 2' · '완료 7' → 완료 수 0 · 0 · 3 · 7
   (진짜 이름 · 번호 없음 — 지어낸 글) */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NaverBook } from "../src/naverBook";

const card = (badge: string, name: string, tel: string, id: string) => `
  <div class="card" style="padding:6px;border-bottom:1px solid #ddd">
    <div><span>확정</span></div>
    <div><span>${name}</span></div>
    <div><span style="color:green">${badge}</span><span>›</span></div>
    <div><span>예약자</span> <span>${name}</span></div>
    <div><span>전화번호</span> <span>${tel}</span></div>
    <div><span>예약번호</span> <span>${id}</span></div>
  </div>`;
const PAGE = `<!doctype html><html><body style="margin:0;font:14px sans-serif">
  <div style="position:absolute;left:10px;top:60px;width:90px"><span>1회차</span></div>
  <div style="position:absolute;left:120px;top:20px;width:300px"><span>평일 무제한 입장권</span></div>
  <div style="position:absolute;left:120px;top:60px;width:300px">
    <div><span>오전10:00</span></div>
    <div><span id="done">이용완료 1</span></div>
    <div><span id="conf">확정 4</span></div>
  </div>
  <div id="panel" style="display:none;position:absolute;left:1000px;top:10px;width:420px">
    ${card("신규예약", "안*희", "***-****-2498", "1417750001")}
    ${card("취소 2", "서*정", "***-****-0896", "1417750002")}
    ${card("완료 3, 취소 2", "서*정", "***-****-1111", "1417750003")}
    ${card("완료 7", "한*영", "***-****-6978", "1417750004")}
  </div>
  <script>
    document.getElementById("conf").addEventListener("click", () => (document.getElementById("panel").style.display = "block"));
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") document.getElementById("panel").style.display = "none"; });
  </script>
</body></html>`;

// 작업 환경 · 실행기마다 크롬 위치가 달라 있는 것을 씀 (niceOtp.test 와 같음)
const CHROME = ["/opt/pw-browsers/chromium-1243/chrome-linux64/chrome", chromium.executablePath()].find((p) => p && existsSync(p));
let dir = "";
let state = "";
beforeAll(async () => {
  const orig = chromium.launch.bind(chromium);
  (chromium as any).launch = (o: any = {}) => orig({ ...o, executablePath: CHROME });
  dir = await mkdtemp(join(tmpdir(), "naver-book-"));
  state = join(dir, "state.json");
  await writeFile(state, JSON.stringify({ cookies: [], origins: [] }));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe.skipIf(!CHROME)("네이버 예약현황 — 확정 칸 목록 (가린 이름 · 전화)", () => {
  it("'신규예약' · '취소 N' 만이면 완료 0, '완료 N, 취소 M' 은 N · 가린 전화 뒷자리로 손님을 가름 · 하루 같은 섞는 값이면 손님 표시가 같음", async () => {
    const read = async (salt?: string) => {
      const nb = await NaverBook.open(state, salt ? { salt } : {});
      try {
        await nb.page.setContent(PAGE);
        const c = await nb.readCells("확정");
        expect(c.cells.map((x) => [x.product, x.time, x.done])).toEqual([["평일 무제한 입장권", "오전10:00", 4]]);
        return await nb.readList(c.cells[0].key, c.cells[0].product, "10:00");
      } finally {
        await nb.close();
      }
    };
    const a = await read("하루값");
    expect(a.map((x) => [x.id, x.n, x.hasName, x.hasTel])).toEqual([
      ["1417750001", 0, true, true],
      ["1417750002", 0, true, true],
      ["1417750003", 3, true, true],
      ["1417750004", 7, true, true],
    ]);
    // 같은 가린 이름(서*정)이라도 전화 뒷자리가 다르면 다른 손님
    expect(a[1].who).not.toBe(a[2].who);
    // 하루 같은 섞는 값 → 다시 열어도 같은 손님 표시 · 값을 안 주면 실행마다 다름
    const b = await read("하루값");
    expect(b.map((x) => x.who)).toEqual(a.map((x) => x.who));
    const c = await read();
    expect(c[0].who).not.toBe(a[0].who);
  }, 60_000);
});

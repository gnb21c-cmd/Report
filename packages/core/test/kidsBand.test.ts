import { describe, expect, it } from "vitest";
import { addDays, Board, dayRange, deskPending, kidsBand, kidsTickets, LY_DAYS, sampleReports } from "../src";

/* 2026-12-01 사장님 — B 첫 화면 키즈 칸을 그룹웨어처럼 (이벤트 무료입장은 이제 없음)
   예정 총 이용자수 · 네이버 판매(완료 · 입장전) · 신규예약 · 현장 판매 · 작년 같은 날(364일 전) · 작년 그달 합계 (지어낸 견본 자료) */

const NOW = new Date("2026-12-01T15:00:00+09:00");

describe("입장 전 오늘 예약 — 통합데스크 1분 현황", () => {
  const desk = { day: "2026-12-01", at: "2026-12-01 14:58:10", done: 30, conf: 12 };
  it("네이버 전체(이용완료 + 확정) − 보고 앱 이용완료 — 15분 칸 사이에 들어온 손님도 빠지지 않게", () => {
    expect(deskPending(desk, "2026-12-01", 28, NOW)).toBe(14);
    expect(deskPending(desk, "2026-12-01", 30, NOW)).toBe(12);
  });
  it("현황이 늦으면(보고 앱이 앞서면) 0 · 20분 넘게 안 오면 · 다른 날이면 모름(null)", () => {
    expect(deskPending({ ...desk, conf: 0 }, "2026-12-01", 33, NOW)).toBe(0);
    expect(deskPending({ ...desk, at: "2026-12-01 14:35:00" }, "2026-12-01", 28, NOW)).toBeNull();
    expect(deskPending({ ...desk, day: "2026-11-30" }, "2026-12-01", 28, NOW)).toBeNull();
    expect(deskPending(null, "2026-12-01", 28, NOW)).toBeNull();
  });
});

describe("키즈 칸", () => {
  const board = new Board(sampleReports("2025-11-01", "2026-12-01"));

  it("오늘 — 예정 = 지금까지 이용(네이버 + 현장 + 이벤트) + 입장 전", () => {
    const b = kidsBand(board, "2026-12-01", true, 10);
    const m = board.day("2026-12-01");
    expect(b.done).toBe(kidsTickets(m));
    expect(b.done).toBe(m.naver + m.walkIn + m.eventFree);
    expect(b.pending).toBe(10);
    expect(b.planned).toBe(b.done + 10);
    expect(b.naverDone).toBe(m.naver);
  });

  it("입장 전을 모르면 예정 = 지금까지 이용 · 지난 날은 입장 전 0", () => {
    expect(kidsBand(board, "2026-12-01", true, null).planned).toBe(
      kidsBand(board, "2026-12-01", true, null).done,
    );
    const past = kidsBand(board, "2026-11-28", false, 99);
    expect(past.pending).toBe(0);
    expect(past.planned).toBe(past.done);
  });

  it("작년 같은 날 = 364일 전 (같은 요일) · 작년 그달 합계", () => {
    const b = kidsBand(board, "2026-12-01", true, 0);
    expect(LY_DAYS).toBe(364);
    expect(b.ly.date).toBe("2025-12-02");
    expect(new Date("2025-12-02T00:00:00Z").getUTCDay()).toBe(new Date("2026-12-01T00:00:00Z").getUTCDay());
    // 작년(교환권 시절)은 카페에서 쓴 키즈 교환권 장 수 — 입장객 비교 화면과 같은 수 (2026-12-28 사장님)
    expect(b.ly.people).toBe(board.day("2025-12-02").kidsPeople);
    expect(b.ly.people).toBe((board.report("2025-12-02")!.cafe!.kidsCoupon || 0) / 30000);
    const dec = dayRange("2025-12-01", "2025-12-31").filter(
      (d) => board.report(d)?.kids || board.report(d)?.naver,
    );
    expect(b.ly.month).toBe("2025-12");
    expect(b.ly.monthPeople).toBe(dec.reduce((a, d) => a + board.day(d).kidsPeople, 0));
  });

  it("작년 자료가 없으면 null", () => {
    const short = new Board(sampleReports("2026-11-01", "2026-12-01"));
    const b = kidsBand(short, "2026-12-01", true, 0);
    expect(b.ly.people).toBeNull();
    expect(b.ly.monthPeople).toBeNull();
    expect(addDays(b.date, -LY_DAYS)).toBe(b.ly.date);
  });
});

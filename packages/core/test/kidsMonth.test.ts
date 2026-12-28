import { describe, expect, it } from "vitest";
import { addDays, Board, dayRange, kidsMonth, sampleReports, weekday } from "../src";

/* 2026-12-10 사장님 — 키즈입장 상세: 금액 옆 입장객 · 작년 같은 날(364일 전) 입장객,
   이달 키즈 입장료 누적 · 입장객 누적을 작년 같은 달(달력 날짜)과 한 그래프에 (지어낸 견본 자료) */

const board = new Board(sampleReports("2025-11-01", "2026-12-10"));
const sumFee = (from: string, to: string) => board.range(from, to).box.키즈입장료;
// 입장객 = metrics kidsPeople (2026-04 부터 네이버 + 현장 + 이벤트 · 그 전은 카페에서 쓴 키즈 교환권 장 수 — 2026-12-28 사장님)
const sumPeople = (from: string, to: string) => dayRange(from, to).reduce((a, d) => a + board.day(d).kidsPeople, 0);

describe("금액 상자 옆 — 그날 입장객 · 작년 같은 날", () => {
  const k = kidsMonth(board, "2026-12-10");
  it("입장객 = 네이버 + 현장 + 이벤트 무료입장 (첫 화면 '총 이용자수'와 같은 수)", () => {
    const m = board.day("2026-12-10");
    expect(k.day.people).toBe(m.naver + m.walkIn + m.eventFree);
    expect(k.day.people).toBeGreaterThan(0);
  });
  it("작년 같은 날 = 364일 전 (같은 요일 — 금액 상자 비교 날)", () => {
    expect(k.day.ly.date).toBe("2025-12-11");
    expect(weekday(k.day.ly.date)).toBe(weekday("2026-12-10"));
    expect(k.day.ly.people).toBe(board.day("2025-12-11").kidsPeople);
    expect(k.day.ly.people).toBe((board.report("2025-12-11")!.cafe!.kidsCoupon || 0) / 30000);
  });
});

describe("이달 누적 — 올해 1일 ~ 마감일 · 작년 같은 달 1일 ~ 말일 (달력 날짜)", () => {
  const k = kidsMonth(board, "2026-12-10");
  it("칸은 그 달 말일까지 · 올해는 마감일 뒤 비움 · 작년은 31일까지 다", () => {
    expect(k.days.length).toBe(31);
    expect(k.month).toBe("2026-12");
    expect(k.lyMonth).toBe("2025-12");
    expect(k.lyTo).toBe("2025-12-10");
    for (const l of [k.fee, k.people]) {
      expect(l.cur[9]).not.toBeNull();
      expect(l.cur[10]).toBeNull();
      expect(l.cur.slice(10).every((v) => v == null)).toBe(true);
      expect(l.ly.every((v) => v != null)).toBe(true);
    }
  });
  it("입장료 누적 = 그날까지 키즈 입장료 합 (보고 앱 기간 합과 같음)", () => {
    expect(k.fee.cur[0]).toBe(sumFee("2026-12-01", "2026-12-01"));
    expect(k.fee.cur[4]).toBe(sumFee("2026-12-01", "2026-12-05"));
    expect(k.fee.cur[9]).toBe(sumFee("2026-12-01", "2026-12-10"));
    expect(k.fee.sum).toBe(k.fee.cur[9]);
    expect(k.fee.lySum).toBe(sumFee("2025-12-01", "2025-12-10"));
    expect(k.fee.ly[9]).toBe(k.fee.lySum);
    expect(k.fee.lyFull).toBe(sumFee("2025-12-01", "2025-12-31"));
    expect(k.fee.ly[30]).toBe(k.fee.lyFull);
  });
  it("입장객 누적 = 그날까지 입장객 합 (작년 교환권 시절은 카페 교환권 장 수)", () => {
    expect(k.people.cur[9]).toBe(sumPeople("2026-12-01", "2026-12-10"));
    expect(k.people.sum).toBe(k.people.cur[9]);
    expect(k.people.lySum).toBe(sumPeople("2025-12-01", "2025-12-10"));
    expect(k.people.lyFull).toBe(sumPeople("2025-12-01", "2025-12-31"));
    expect(k.people.ly[30]).toBe(k.people.lyFull);
    // 쌓은 값이라 줄지 않음
    for (let i = 1; i < 10; i++) expect(k.people.cur[i]!).toBeGreaterThanOrEqual(k.people.cur[i - 1]!);
  });
  it("문 닫은 날(자료 없음)은 더하지 않고 그대로 이어감", () => {
    // 2026-02-17 설날 휴무 (견본 자료에 없음)
    const feb = kidsMonth(board, "2026-02-20");
    expect(feb.people.cur[16]).toBe(feb.people.cur[15]);
    expect(feb.fee.cur[16]).toBe(feb.fee.cur[15]);
  });
});

describe("작년 자료가 없거나 모자라면 견주지 않음", () => {
  it("작년 자료가 없으면 작년 선 · 합 · 같은 날 모두 비움", () => {
    const short = new Board(sampleReports("2026-11-01", "2026-12-10"));
    const k = kidsMonth(short, "2026-12-10");
    expect(k.fee.ly.every((v) => v == null)).toBe(true);
    expect(k.people.ly.every((v) => v == null)).toBe(true);
    expect(k.fee.lySum).toBeNull();
    expect(k.fee.lyFull).toBeNull();
    expect(k.people.lySum).toBeNull();
    expect(k.day.ly.people).toBeNull();
    expect(k.people.sum).toBeGreaterThan(0);
  });
  it("작년 같은 기간 자료가 80% 아래면 같은 기간은 견주지 않음 (선은 있는 만큼 그림)", () => {
    // 작년 12월은 7일부터만 있음 → 1 ~ 10일 중 4일(40%)뿐
    const part = new Board(sampleReports("2025-12-07", "2026-12-10"));
    const k = kidsMonth(part, "2026-12-10");
    expect(k.people.lySum).toBeNull();
    expect(k.fee.lySum).toBeNull();
    // 한 달 전체는 25일 / 31일 = 80.6% → 견줌
    expect(k.people.lyFull).toBe(dayRange("2025-12-07", "2025-12-31").reduce((a, d) => a + part.day(d).kidsPeople, 0));
    expect(k.people.ly[5]).toBe(0);
    expect(k.people.ly[6]).toBe(part.day("2025-12-07").kidsPeople);
  });
  it("이달 자료가 아직 없으면 올해 선은 비움", () => {
    const k = kidsMonth(board, "2027-01-03");
    expect(k.fee.cur.every((v) => v == null)).toBe(true);
    expect(k.people.cur.every((v) => v == null)).toBe(true);
    expect(k.people.sum).toBe(0);
  });
});

describe("달 길이가 다를 때 (2월 29일)", () => {
  it("2028-02-29 → 작년 같은 달은 28일까지 · 같은 기간 끝은 2월 28일", () => {
    const leap = new Board(sampleReports("2027-01-01", "2028-02-29"));
    const k = kidsMonth(leap, "2028-02-29");
    expect(k.days.length).toBe(29);
    expect(k.lyTo).toBe("2027-02-28");
    expect(k.people.ly[27]).not.toBeNull();
    expect(k.people.ly[28]).toBeNull();
    expect(k.people.cur[28]).not.toBeNull();
    expect(k.people.lySum).toBe(k.people.ly[27]);
    expect(k.day.ly.date).toBe(addDays("2028-02-29", -364));
  });
});

import { describe, expect, it } from "vitest";
import { addDays, lySame, sampleReports, Board, dashboard, kidsBand, kidsCompare } from "../src";

/* 2026-12-31 사장님 — "364일 비교 … 특정일 오늘 같은 날, 그리고 휴일도, 요일이 아닌 일자 기준으로 비교되어야 할 때는 비교 의미가 없는 수치 차이가 생겨"
   → 하루 비교의 작년 날: 날짜가 정해진 날은 같은 날짜 · 음력 휴일은 같은 이름 · 그 밖은 364일 전(작년 그 날이 공휴일이면 옮김) */
describe("하루 비교의 작년 같은 날 (lySame)", () => {
  it("12-31(목) ↔ 작년 12-31(수) — 예전엔 364일 전 1-1(목, 신정)과 견줘 뜻 없는 차이", () => {
    expect(addDays("2026-12-31", -364)).toBe("2026-01-01");
    expect(lySame("2026-12-31")).toMatchObject({ date: "2025-12-31", why: "fixed", head: "작년 같은 날짜" });
  });
  it("1-1 · 이브 · 성탄 · 삼일절 · 어린이날 · 광복절 · 한글날도 같은 날짜", () => {
    for (const [d, ly] of [
      ["2027-01-01", "2026-01-01"],
      ["2026-12-24", "2025-12-24"],
      ["2026-12-25", "2025-12-25"],
      ["2027-03-01", "2026-03-01"],
      ["2027-05-05", "2026-05-05"],
      ["2027-08-15", "2026-08-15"],
      ["2027-10-09", "2026-10-09"],
    ])
      expect(lySame(d)).toMatchObject({ date: ly, why: "fixed" });
  });
  it("음력 휴일은 작년 같은 이름의 날 — 설날 2027-02-07 ↔ 2026-02-17 · 설날 전날 ↔ 설날 전날 · 추석 2026-09-25 ↔ 2025-10-06", () => {
    expect(lySame("2027-02-07")).toMatchObject({ date: "2026-02-17", why: "lunar", head: "작년 설날" });
    expect(lySame("2027-02-06")).toMatchObject({ date: "2026-02-16", why: "lunar" });
    expect(lySame("2026-09-25")).toMatchObject({ date: "2025-10-06", why: "lunar", head: "작년 추석" });
  });
  it("보통 날은 364일 전 (같은 주 · 같은 요일)", () => {
    expect(lySame("2026-12-17")).toMatchObject({ date: "2025-12-18", why: "week", note: "364일 전 = 같은 주 · 같은 요일" });
    expect(lySame("2027-01-02")).toMatchObject({ date: "2026-01-03", why: "week" });
  });
  it("364일 전이 날짜가 정해진 날이면 작년 같은 날짜(쉬는 날 · 일하는 날이 같을 때) — 12-30(수) ↔ 작년 12-30(화), 1-31 ↔ 1-1 같은 일 없음", () => {
    expect(addDays("2026-12-30", -364)).toBe("2025-12-31");
    expect(lySame("2026-12-30")).toMatchObject({ date: "2025-12-30", why: "shift", head: "작년 같은 날짜" });
  });
  it("364일 전이 작년 음력 휴일이면 한 주 옮김 — 2026-10-06(화) ↔ 364일 전 2025-10-07(추석 다음날) 대신 한 주 앞 같은 요일 일하는 날", () => {
    expect(addDays("2026-10-06", -364)).toBe("2025-10-07");
    expect(lySame("2026-10-06")).toMatchObject({ date: "2025-09-30", why: "shift", head: "작년 같은 요일" });
  });
  it("대체 휴일끼리 — 2026-10-05(개천절 대체 휴일) ↔ 364일 전 2025-10-06(추석) 은 둘 다 공휴일이라 그대로", () => {
    expect(lySame("2026-10-05")).toMatchObject({ date: "2025-10-06", why: "week" });
  });
  it("대체 휴일처럼 작년에 같은 이름이 없는 공휴일은 가까운 쉬는 날", () => {
    const r = lySame("2027-02-09");
    expect(["rest", "week"]).toContain(r.why);
    expect(r.date).not.toBe("2026-02-10");
  });
});

describe("하루 비교 화면이 lySame 을 씀 · 누계는 예전 그대로(364일 · 달력)", () => {
  const board = new Board(sampleReports("2025-01-01", "2026-12-31"));
  it("마감일 비교(dashboard.lyDate) · 키즈 작년 같은 날 · 키즈 일일 비교 = 작년 12-31", () => {
    const d = dashboard(board, "2026-12-31");
    expect(d.lyDate).toBe("2025-12-31");
    expect(d.lySame.why).toBe("fixed");
    expect(kidsBand(board, "2026-12-31", false, null).ly.date).toBe("2025-12-31");
    expect(kidsCompare(board, "2026-12-31").day.ly.from).toBe("2025-12-31");
  });
  it("올해 누계(작년 같은 기간)는 364일 전 범위 그대로 — 하루를 옮겨도 기간 합이 겹치거나 빠지지 않게", () => {
    const d = dashboard(board, "2026-12-31");
    expect(d.lyYear.from).toBe(addDays("2026-01-01", -364));
    expect(d.lyYear.to).toBe(addDays("2026-12-31", -364));
  });
});

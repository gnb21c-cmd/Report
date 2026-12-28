import { describe, expect, it } from "vitest";
import { Board, dayRange, kidsBand, kidsCompare, kidsMonth, kidsPeopleOn, lyCalendar, lyDay, OLD_VOUCHER_PRICE, peopleSum, sampleReports, weekday, type DayReport } from "../src";

/* 2026-12-17 사장님 — 키즈 입장객 총 수 비교: 첫 화면 '작년 같은 날'을 누르면 작년 · 올해를 같은 잣대(총 수)로
   일일 · 월간 · 누적. 네이버만이 아니라 현장 판매까지, 2026-03 까지(교환권 방식)는 카페에서 쓴 키즈 교환권 장 수 (2026-12-28 사장님 — 지어낸 견본 자료) */

const board = new Board(sampleReports("2024-12-01", "2026-12-17"));
const people = (from: string, to: string) => dayRange(from, to).reduce((a, d) => a + (board.report(d) ? board.day(d).kidsPeople : 0), 0);
/** 그날 카페에서 쓴 키즈 교환권 장 수 (견본은 늘 3만원 교환권) */
const used = (b: Board, d: string) => (b.report(d)?.cafe?.kidsCoupon || 0) / OLD_VOUCHER_PRICE;

describe("입장객 총 수 = 2026-04 부터 네이버 + 현장 판매 + 이벤트 무료입장 (네이버만이 아님)", () => {
  it("그날 = 첫 화면 '총 이용자수' · 키즈입장 상세 '입장객'과 같은 수", () => {
    const k = kidsCompare(board, "2026-12-17");
    const m = board.day("2026-12-17");
    expect(k.day.now.people).toBe(m.naver + m.walkIn + m.eventFree);
    expect(k.day.now.people).toBe(kidsBand(board, "2026-12-17", false, null).done);
    expect(k.day.now.people).toBe(kidsMonth(board, "2026-12-17").day.people);
    expect(k.day.now.walkIn).toBeGreaterThan(0);
    expect(k.day.now.people).toBeGreaterThan(k.day.now.naver);
  });
  it("나눔 칸을 더하면 총 수", () => {
    const k = kidsCompare(board, "2026-12-17");
    for (const s of [k.day.now, k.day.ly, k.month.now, k.month.ly, k.month.lyFull, k.year.now, k.year.ly]) expect(s.voucher + s.naver + s.walkIn + s.eventFree).toBe(s.people);
  });
});

describe("교환권 방식(2026-03 까지 — 작년 전체 · 올해 1 ~ 3월)은 카페에서 쓴 키즈 교환권 장 수 (2026-12-28 사장님)", () => {
  it("작년 같은 날(교환권 시절)은 카페 교환권 장 수 — 입장 발행(네이버 + 현장 구매)이 아님 · 첫 화면 '작년 같은 날' 칸과 같은 수", () => {
    const k = kidsCompare(board, "2026-12-17");
    const band = kidsBand(board, "2026-12-17", false, null);
    expect(k.day.ly.from).toBe("2025-12-18");
    expect(k.day.ly.people).toBe(used(board, "2025-12-18"));
    expect(k.day.ly.people).toBe(band.ly.people);
    expect(k.month.lyFull.people).toBe(band.ly.monthPeople);
    expect(k.day.ly.voucher).toBe(k.day.ly.people);
    // 교환권 시절 날은 네이버 · 현장 · 이벤트 칸에 넣지 않음 (나눔 칸을 더하면 총 수)
    expect(k.year.ly.naver + k.year.ly.walkIn + k.year.ly.eventFree).toBe(0);
    expect(k.year.ly.people).toBe(dayRange(lyDay("2026-01-01"), lyDay("2026-12-17")).reduce((a, d) => a + used(board, d), 0));
    // 견본은 교환권을 가끔 안 쓰거나 다른 날 것을 씀 → 입장 발행과 다른 수
    const issued = dayRange("2025-01-01", "2025-12-31").reduce((a, d) => a + (board.report(d)?.kids?.kids?.issued || 0), 0);
    expect(peopleSum(board, "2025-01-01", "2025-12-31").people).not.toBe(issued);
  });
  it("올해 누적은 1 ~ 3월만 교환권, 4월부터는 네이버 + 현장 + 이벤트 (카페 사은권은 세지 않음)", () => {
    const k = kidsCompare(board, "2026-12-17");
    const q1 = peopleSum(board, "2026-01-01", "2026-03-31");
    expect(q1.people).toBe(q1.voucher);
    expect(q1.voucher).toBe(dayRange("2026-01-01", "2026-03-31").reduce((a, d) => a + used(board, d), 0));
    expect(k.year.now.voucher).toBe(q1.voucher);
    expect(k.month.now.voucher).toBe(0);
    expect(kidsCompare(board, "2026-03-31").day.now.people).toBe(used(board, "2026-03-31"));
    const apr = kidsCompare(board, "2026-04-01");
    const m = board.day("2026-04-01");
    expect(apr.day.now.voucher).toBe(0);
    expect(apr.day.now.people).toBe(m.naver + m.walkIn + m.eventFree);
  });
  it("2만원 교환권 날 (2025-01 평일 — 그날 입장 발행의 절반 넘게 2만원 표)은 사용액 ÷ 2만원", () => {
    const day = "2025-01-08";
    const rs = sampleReports("2024-12-01", "2026-12-17").map((r) => {
      if (r.date !== day) return r;
      const k = r.kids!.kids!;
      return { ...r, kids: { ...r.kids!, kids: { ...k, issued20: k.issued } }, cafe: { ...r.cafe!, kidsCoupon: 37 * 20000 } };
    });
    const b = new Board(rs);
    expect(kidsPeopleOn(b, day)).toBe(37);
    expect(b.day(day).kidsVoucherUsed).toBe(37);
    // 2만원 표가 절반 아래면 3만원
    const rs2 = rs.map((r) => (r.date === day ? { ...r, kids: { ...r.kids!, kids: { ...r.kids!.kids!, issued20: 1 } }, cafe: { ...r.cafe!, kidsCoupon: 37 * 30000 } } : r));
    expect(kidsPeopleOn(new Board(rs2), day)).toBe(37);
  });
  it("교환권 시절 카페 자료가 없는 날은 '자료 없음' (0명으로 세지 않음)", () => {
    const day = "2025-12-18";
    const b = new Board(sampleReports("2024-12-01", "2026-12-17").map((r) => (r.date === day ? { ...r, cafe: undefined } : r)));
    expect(kidsPeopleOn(b, day)).toBeNull();
    expect(peopleSum(b, day, day).days).toBe(0);
    // 2026-04 부터는 카페 자료가 없어도 키즈 POS · 네이버로
    const b2 = new Board(sampleReports("2026-12-01", "2026-12-17").map((r) => (r.date === "2026-12-10" ? { ...r, cafe: undefined } : r)));
    expect(kidsPeopleOn(b2, "2026-12-10")).toBe(b2.day("2026-12-10").naver + b2.day("2026-12-10").walkIn + b2.day("2026-12-10").eventFree);
  });
});

describe("일일 · 월간 · 누적 — 보고 앱 비교 규칙 그대로", () => {
  const k = kidsCompare(board, "2026-12-17");
  it("일일 = 그날 ↔ 364일 전 (같은 요일)", () => {
    expect(k.day.ly.from).toBe(lyDay("2026-12-17"));
    expect(weekday(k.day.ly.from)).toBe(weekday("2026-12-17"));
    expect(k.day.ok).toBe(true);
  });
  it("월간 = 이달 1일 ~ 그날 ↔ 작년 같은 달 1일 ~ 같은 날짜 (달력) · 작년 그달 전체", () => {
    expect([k.month.now.from, k.month.now.to]).toEqual(["2026-12-01", "2026-12-17"]);
    expect([k.month.ly.from, k.month.ly.to]).toEqual(["2025-12-01", "2025-12-17"]);
    expect(k.month.now.people).toBe(people("2026-12-01", "2026-12-17"));
    expect(k.month.ly.people).toBe(people("2025-12-01", "2025-12-17"));
    expect(k.month.lyFull.people).toBe(people("2025-12-01", "2025-12-31"));
    expect(k.month.ok && k.month.lyFullOk).toBe(true);
  });
  it("누적 = 올해 1월 1일 ~ 그날 ↔ 364일 전 같은 기간", () => {
    expect([k.year.now.from, k.year.now.to]).toEqual(["2026-01-01", "2026-12-17"]);
    expect([k.year.ly.from, k.year.ly.to]).toEqual([lyDay("2026-01-01"), lyDay("2026-12-17")]);
    expect(k.year.now.people).toBe(people("2026-01-01", "2026-12-17"));
    expect(k.year.ly.people).toBe(people(lyDay("2026-01-01"), lyDay("2026-12-17")));
    expect(k.year.ok).toBe(true);
  });
  it("문 닫은 날(자료 없음)은 날 수 · 합에서 빠짐", () => {
    // 견본 휴무 2026-02-17
    const feb = peopleSum(board, "2026-02-01", "2026-02-28");
    expect(feb.days).toBe(27);
    expect(feb.people).toBe(people("2026-02-01", "2026-02-28"));
  });
});

describe("그래프 — 날마다 · 달마다 · 한 해 쌓은 수", () => {
  const k = kidsCompare(board, "2026-12-17");
  it("날마다: 올해는 그날까지 · 작년은 n일의 364일 전 (같은 요일)", () => {
    expect(k.daily.days.length).toBe(31);
    expect(k.daily.cur[16]).toBe(kidsPeopleOn(board, "2026-12-17"));
    expect(k.daily.cur.slice(17).every((v) => v == null)).toBe(true);
    expect(k.daily.ly[0]).toBe(kidsPeopleOn(board, lyDay("2026-12-01")));
    expect(k.daily.ly[30]).toBe(kidsPeopleOn(board, lyDay("2026-12-31")));
  });
  it("달마다: 올해는 그달 그날까지 · 작년은 같은 달 전체, 이번 달만 같은 날짜까지 (반 달 ↔ 한 달 전체로 견주지 않음)", () => {
    expect(k.monthly.cur[11]).toBe(k.month.now.people);
    expect(k.monthly.cur[10]).toBe(people("2026-11-01", "2026-11-30"));
    expect(k.monthly.ly[11]).toBe(k.month.ly.people);
    expect(k.monthly.ly[11]).toBe(people("2025-12-01", "2025-12-17"));
    expect(k.monthly.ly[10]).toBe(people("2025-11-01", "2025-11-30"));
    expect(k.monthly.ly[0]).toBe(people("2025-01-01", "2025-01-31"));
  });
  it("한 해 쌓은 수: 마지막 칸 = 올해 1월 1일 ~ 그날 · 작년은 같은 날짜까지 쌓은 수", () => {
    expect(k.cumulative.cur[11]).toBe(people("2026-01-01", "2026-12-17"));
    expect(k.cumulative.ly[11]).toBe(people("2025-01-01", "2025-12-17"));
    expect(k.cumulative.ly[10]).toBe(people("2025-01-01", "2025-11-30"));
    for (let i = 1; i < 12; i++) expect(k.cumulative.cur[i]!).toBeGreaterThanOrEqual(k.cumulative.cur[i - 1]!);
  });
  it("한 해 쌓은 수: 이번 달 뒤 작년 칸은 그달 끝까지 다 더함 (이번 달 나머지 날도 빠지지 않음)", () => {
    const jun = kidsCompare(board, "2026-06-15");
    expect(jun.cumulative.ly[5]).toBe(people("2025-01-01", "2025-06-15"));
    expect(jun.cumulative.ly[6]).toBe(people("2025-01-01", "2025-07-31"));
    expect(jun.monthly.ly[6]).toBe(people("2025-07-01", "2025-07-31"));
    expect(jun.monthly.cur[6]).toBeNull();
  });
});

describe("오늘 마감 전 — 일일은 지금까지, 월간 · 누적은 어제까지", () => {
  const k = kidsCompare(board, "2026-12-17", { cumTo: "2026-12-16" });
  it("월간 · 누적 · 달마다는 어제까지 (작년도 같은 날짜까지)", () => {
    expect(k.cumTo).toBe("2026-12-16");
    expect(k.day.now.from).toBe("2026-12-17");
    expect(k.month.now.to).toBe("2026-12-16");
    expect(k.month.ly.to).toBe(lyCalendar("2026-12-16"));
    expect(k.year.ly.to).toBe(lyDay("2026-12-16"));
    expect(k.monthly.cur[11]).toBe(people("2026-12-01", "2026-12-16"));
  });
  it("1일 마감 전이면 월간은 빈 기간 (작년도 빈 기간 — 견주지 않음)", () => {
    const d = kidsCompare(board, "2026-12-01", { cumTo: "2026-11-30" });
    expect(d.month.now.days).toBe(0);
    expect(d.month.ly.days).toBe(0);
    expect(d.month.ok).toBe(false);
    expect(d.monthly.cur[10]).toBe(people("2026-11-01", "2026-11-30"));
    expect(d.monthly.cur[11]).toBeNull();
  });
  it("1월 1일 마감 전이면 올해 누적 · 그래프는 없음", () => {
    const b = new Board(sampleReports("2025-12-01", "2027-01-01"));
    const d = kidsCompare(b, "2027-01-01", { cumTo: "2026-12-31" });
    expect(d.year.now.days).toBe(0);
    expect(d.year.ok).toBe(false);
    expect(d.monthly.cur.every((v) => v == null)).toBe(true);
    expect(d.day.now.days).toBe(1);
  });
});

describe("작년 자료가 모자라면 견주지 않음 (80% — 보고 앱 comparable)", () => {
  it("작년 같은 기간 자료가 없으면 ok = false · 그래프 작년은 비움", () => {
    const b = new Board(sampleReports("2026-12-01", "2026-12-17"));
    const k = kidsCompare(b, "2026-12-17");
    expect(k.day.ok).toBe(false);
    expect(k.month.ok).toBe(false);
    expect(k.year.ok).toBe(false);
    expect(k.daily.ly.every((v) => v == null)).toBe(true);
    expect(k.monthly.ly.every((v) => v == null)).toBe(true);
  });
  it("작년 그달 자료가 절반이면 월간 견줌 안 함", () => {
    const keep = (r: DayReport) => r.date < "2025-12-01" || r.date > "2025-12-31" || Number(r.date.slice(8)) <= 8;
    const b = new Board(sampleReports("2024-12-01", "2026-12-17").filter(keep));
    const k = kidsCompare(b, "2026-12-17");
    expect(k.month.ly.days).toBe(8);
    expect(k.month.ok).toBe(false);
    expect(k.month.lyFullOk).toBe(false);
    expect(k.day.ok).toBe(false);
    expect(k.day.ly.from).toBe("2025-12-18");
  });
});

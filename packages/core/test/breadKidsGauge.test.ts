import { describe, expect, it } from "vitest";
import {
  Board,
  dayRange,
  DEFAULT_LEARNED,
  FINAL_KIDS_MIN_CHANGE,
  kidsExcess,
  kidsGauge,
  kidsSlope,
  makeFinal,
  OLD_VOUCHER_PRICE,
  specialPlanFactor,
  specialStep,
  type DayReport,
  type OrderDoc,
  type PlanDoc,
  type StorePart,
} from "../src";

/* 2026-12-31 사장님 — "연말에 사람이 많이 몰리는 이유 … 방학 기간이야 (초등학생 · 유치원 · 어린이집)" · "1월 10일 전후로 다시 빵량이 줄어"
   → 특별 기간 평일 배수를 올해 키즈 입장객 흐름으로 따라감 (breadSpecial.ts kidsGauge). 숫자는 모두 지어낸 것 */
const H = () => Array.from({ length: 12 }, () => 0);
const isWeekend = (d: string) => [0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay());
/** 하루 — 카페 소금빵 판매 · 키즈 입장객 (작년 = 교환권 시절이라 카페에서 쓴 교환권 장 수 · 올해 = 네이버 입장권 수) */
function day(date: string, bread: number, kids: number): DayReport {
  const voucher = date < "2026-04-01";
  const cafe: StorePart = {
    v: 1,
    store: "cafe",
    date,
    basis: "receipt",
    file: "t.xls",
    sheetNet: 0,
    posNet: 0,
    voucher: 0,
    sectors: { 바리스타: 0, 베이커리: 0, 키친: 0, 기타: 0 },
    cups: 100,
    teams: 0,
    teamSizes: [0, 0, 0, 0, 0, 0],
    hourly: { sectors: { 바리스타: H(), 베이커리: H(), 키친: H(), 기타: H() }, cups: H(), teams: H() },
    products: [["소금빵", "베이커리", bread, bread * 4000]],
    refunds: { receipts: 0, lines: 0, unmatched: 0, amount: 0 },
    kids: null,
    ...(voucher ? { kidsCoupon: kids * OLD_VOUCHER_PRICE } : {}),
  };
  const tickets = Array.from({ length: 20 }, () => 0);
  if (!voucher) tickets[0] = kids;
  return { date, cafe, naver: { v: 1, date, tickets, newVisitors: tickets.map(() => 0) } };
}

/** 작년: 평일 빵 50 · 키즈 30 / 주말 빵 200 · 키즈 150
    방학 한가운데 12-29 ~ 1-2 평일 빵 100(2배) · 키즈 130(넘침 100) / 1-5 ~ 1-9 평일 빵 75(1.5배) · 키즈 80(넘침 50) / 1-12 부터 키즈 35(넘침 5) · 빵 52 */
function lastYear(): DayReport[] {
  return dayRange("2025-10-01", "2026-01-31").map((d) => {
    if (isWeekend(d)) return day(d, 200, 150);
    if (d >= "2025-12-29" && d <= "2026-01-02") return day(d, 100, 130);
    if (d >= "2026-01-05" && d <= "2026-01-09") return day(d, 75, 80);
    if (d >= "2026-01-12" && d <= "2026-01-17") return day(d, 52, 35);
    return day(d, 50, 30);
  });
}
/** 올해: 평일 빵 40 · 키즈 30 / 주말 빵 160 · 키즈 150 · 방학 평일 키즈(vac) — 날마다 (그 밖 평일은 30) */
function thisYear(to: string, vac: Record<string, number>): DayReport[] {
  return dayRange("2026-10-01", to).map((d) => (isWeekend(d) ? day(d, 160, 150) : day(d, 40, vac[d] ?? 30)));
}
const boardOf = (to: string, vac: Record<string, number>) => new Board([...lastYear(), ...thisYear(to, vac)]);

describe("키즈 넘침 = 그날 키즈 − 견줄 날(같은 요일 · 특별 기간 앞 4번) 평균", () => {
  it("작년 12-30(화) 130 − 30 = 100 · 교환권 시절은 카페에서 쓴 교환권 장 수로 셈 · 올해는 네이버 + 현장", () => {
    const b = boardOf("2026-12-30", { "2026-12-29": 110 });
    expect(kidsExcess(b, "2025-12-30")).toBe(100);
    expect(kidsExcess(b, "2026-12-29")).toBe(80);
    expect(kidsExcess(b, "2026-12-22")).toBe(0);
  });
  it("작년 철 키즈 1명당 빵 배수 = (빵 배수 − 1) ÷ 넘침 의 가운데 값 — 100명 넘침 2배 · 50명 넘침 1.5배 → 0.01", () => {
    expect(kidsSlope(boardOf("2026-12-30", {}), "2027-01-05")).toBeCloseTo(0.01);
  });
});

describe("방학이 작년만큼 이어질 때 — 넘침끼리 견줘 늘어난 몫만 올해 세기만큼 (g)", () => {
  // 올해 연말 주 평일 키즈 110(넘침 80) — 작년 같은 때 넘침 100 → g 0.8
  const vac = { "2026-12-28": 110, "2026-12-29": 110, "2026-12-30": 110 };
  const b = boardOf("2026-12-30", vac);
  it("다음 주 월(1-4) ↔ 작년 1-5 배수 1.5 → 1 + 0.5 × 0.8 = 1.4 · 소금빵 40 × 1.4 = 56", () => {
    const g = kidsGauge(b, "2027-01-04", "2026-12-30")!;
    expect(g.mode).toBe("g");
    expect(g.g).toBeCloseTo(0.8);
    expect(g.days).toEqual(["2026-12-30", "2026-12-29"]);
    const f = specialPlanFactor(b, "2027-01-04", "2026-12-30")!;
    expect(f.raw).toBeCloseTo(1.5);
    expect(f.factor).toBeCloseTo(1.4);
    const st = specialStep(b, {}, DEFAULT_LEARNED, "2026-12-31", "2026-12-30", "2027-01-04")!;
    expect(st.items.find((i) => i.name === "소금빵")?.qty).toBe(56);
    expect(st.special?.kids?.g).toBeCloseTo(0.8);
  });
  it("주말 · 공휴일 · 이브 · 성탄은 키즈 보정 없음 (작년 배수 그대로)", () => {
    for (const d of ["2027-01-02", "2027-01-03", "2027-01-01", "2026-12-24", "2026-12-25"]) expect(kidsGauge(b, d, "2026-12-30")).toBeNull();
  });
  it("올해 이 철 방학 평일 자료가 아직 없으면 키즈 보정 없음 → 예전 방학 보정(음료 잔 수) 그대로", () => {
    const b0 = boardOf("2026-12-23", {});
    expect(kidsGauge(b0, "2026-12-28", "2026-12-23")).toBeNull();
    expect(specialPlanFactor(b0, "2026-12-28", "2026-12-23")?.kids).toBeUndefined();
  });
});

describe("방학이 작년보다 일찍 끝나거나 늦게 끝날 때", () => {
  it("올해 1-4 · 1-5 키즈가 30(넘침 0)으로 돌아옴 · 작년 같은 때(1-5 · 1-6)는 넘침 50 → g 0.3(바닥) → 1-8(금) 배수 1 + 0.5 × 0.3 = 1.15", () => {
    const b = boardOf("2027-01-05", { "2026-12-28": 110, "2026-12-29": 110, "2026-12-30": 110, "2026-12-31": 110 });
    const f = specialPlanFactor(b, "2027-01-08", "2027-01-05")!;
    expect(f.kids?.mode).toBe("g");
    expect(f.kids?.g).toBe(0.3);
    expect(f.factor).toBeCloseTo(1.15);
  });
  it("올해 1-4 · 1-5 도 키즈 130(넘침 100) · 작년 같은 때는 넘침 50 → g 2 → 1-8 배수 1 + 0.5 × 2 = 2", () => {
    const vac = Object.fromEntries(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-04", "2027-01-05"].map((d) => [d, 130]));
    const f = specialPlanFactor(boardOf("2027-01-05", vac), "2027-01-08", "2027-01-05")!;
    expect(f.kids?.g).toBeCloseTo(2);
    expect(f.factor).toBeCloseTo(2);
  });
  it("작년엔 1-12 에 방학이 끝났는데(넘침 5) 올해는 1-11 · 1-12 도 키즈 110(넘침 80) → 이어지는 중: max(작년 배수, 1 + 0.01 × 80) = 1.8", () => {
    const days = dayRange("2026-12-28", "2027-01-12").filter((d) => !isWeekend(d));
    const b = boardOf("2027-01-12", Object.fromEntries(days.map((d) => [d, 110])));
    const g = kidsGauge(b, "2027-01-14", "2027-01-12")!;
    expect(g.mode).toBe("persist");
    expect(g.lyDays).toEqual(["2026-01-13", "2026-01-12"]);
    const f = specialPlanFactor(b, "2027-01-14", "2027-01-12")!;
    expect(f.raw).toBeCloseTo(52 / 50);
    expect(f.factor).toBeCloseTo(1.8);
  });
  it("둘 다 방학이 끝남(넘침 없음) → 작년 배수 그대로", () => {
    const b = boardOf("2027-01-12", { "2026-12-28": 110, "2026-12-29": 110 });
    const f = specialPlanFactor(b, "2027-01-14", "2027-01-12")!;
    expect(f.kids?.mode).toBe("flat");
    expect(f.factor).toBeCloseTo(f.raw);
  });
});

describe("3일 뒤 최종안 — 주간안 뒤 키즈 흐름이 바뀌면 빵마다 배수 비율만큼", () => {
  const line = (qty: number, at: string) => ({ qty, by: "매니저", at });
  // 주간안(12-31, 어제까지 = 12-30): 올해 넘침 80 · 작년 100 → 1-8(금) 배수 1 + 0.5 × 0.8 = 1.4 → 소금빵 40 × 1.4 = 56
  const vacWeek = { "2026-12-28": 110, "2026-12-29": 110, "2026-12-30": 110 };
  const week = specialStep(boardOf("2026-12-30", vacWeek), {}, DEFAULT_LEARNED, "2026-12-31", "2026-12-30", "2027-01-08")!;
  it("주간안 1-8 소금빵 56 (배수 1.4)", () => {
    expect(week.special?.factor).toBeCloseTo(1.4);
    expect(week.items.find((i) => i.name === "소금빵")?.qty).toBe(56);
  });
  it("1-5 최종안: 1-4 · 1-5 도 넘침 100 (작년 같은 때 50) → 배수 2 → 2 ÷ 1.4 배 · 매니저가 잠정 확정한 60 → 86", () => {
    const vac = { ...vacWeek, "2026-12-31": 110, "2027-01-04": 130, "2027-01-05": 130 };
    const plan: PlanDoc = { v: 2, date: "2027-01-08", week };
    const order: OrderDoc = { v: 2, date: "2027-01-08", provisional: { 소금빵: line(60, "2026-12-31T08:00:00Z") }, final: {} };
    const fin = makeFinal(boardOf("2027-01-05", vac), {}, DEFAULT_LEARNED, "2027-01-05", "2027-01-05", plan, order)!;
    expect(fin.special?.final).toMatchObject({ applied: true, factor: expect.closeTo(2), scale: expect.closeTo(2 / 1.4) });
    expect(fin.items.find((i) => i.name === "소금빵")?.qty).toBe(Math.ceil((60 * 2) / 1.4 - 1e-9));
  });
  it(`배수 차이가 ${FINAL_KIDS_MIN_CHANGE * 100}% 안이면 매니저 수량 그대로 (작은 흔들림으로 건드리지 않음)`, () => {
    // 1-4 · 1-5 넘침 50 = 작년 같은 때 50 · 12-30 · 12-31 은 이미 빠짐 → g 1 → 배수 1.5 ÷ 1.4 = 1.07 → 바꿈 / 넘침 47 → g 0.94 → 1.47 ÷ 1.4 = 1.05 경계
    const vac = { ...vacWeek, "2026-12-31": 110, "2027-01-04": 80, "2027-01-05": 80 };
    const plan: PlanDoc = { v: 2, date: "2027-01-08", week };
    const order: OrderDoc = { v: 2, date: "2027-01-08", provisional: { 소금빵: line(56, "2026-12-31T08:00:00Z") }, final: {} };
    const fin = makeFinal(boardOf("2027-01-05", vac), {}, DEFAULT_LEARNED, "2027-01-05", "2027-01-05", plan, order)!;
    expect(fin.special?.final?.factor).toBeCloseTo(1.5);
    expect(fin.special?.final?.applied).toBe(true);
    const near = { ...vacWeek, "2026-12-31": 110, "2027-01-04": 70, "2027-01-05": 74 };
    const fin2 = makeFinal(boardOf("2027-01-05", near), {}, DEFAULT_LEARNED, "2027-01-05", "2027-01-05", plan, order)!;
    expect(fin2.special?.final?.applied).toBe(false);
    expect(fin2.items.find((i) => i.name === "소금빵")?.qty).toBe(56);
  });
});

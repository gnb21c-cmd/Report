import { describe, expect, it } from "vitest";
import {
  announcedUntil,
  Board,
  trendPastDays,
  DEFAULT_LEARNED,
  dayRange,
  isDiscontinued,
  isSpecialDay,
  makeFinal,
  makeWeek,
  specialBaseDays,
  specialFactor,
  specialLastYear,
  specialStep,
  vacationAdj,
  type DayReport,
  type OrderDoc,
  type PlanDoc,
  type StorePart,
} from "../src";

/* 2026-12-21 사장님 — "당연히 같은 평일로 계산하면 안 되는 거였지": 연말 · 연초(12-24 ~ 1-2)와 평일 공휴일은
   작년 같은 때 배수 × 올해 견줄 날 수요 (breadSpecial.ts). 숫자는 모두 지어낸 것 */
const H = () => Array.from({ length: 12 }, () => 0);
function day(
  date: string,
  bread: [string, number][],
  half: Record<string, number> = {},
  cups = 100,
): DayReport {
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
    cups,
    teams: 0,
    teamSizes: [0, 0, 0, 0, 0, 0],
    hourly: { sectors: { 바리스타: H(), 베이커리: H(), 키친: H(), 기타: H() }, cups: H(), teams: H() },
    products: bread.map(([n, q]) => [n, "베이커리", q, q * 4000]),
    refunds: { receipts: 0, lines: 0, unmatched: 0, amount: 0 },
    kids: null,
    bakeryHalfBy: half,
  };
  return { date, cafe };
}
const reports: DayReport[] = [];
// 작년 — 수요일 100 + 100, 작년 이브(수) 150 + 150 → 1.5배 / 주말 250 + 250, 작년 성탄(목) 300 + 300 → 1.2배 / 그 밖 평일 50 + 50
for (const d of dayRange("2025-10-20", "2025-12-31")) {
  const w = new Date(`${d}T00:00:00Z`).getUTCDay();
  const q =
    d === "2025-12-24"
      ? 150
      : d === "2025-12-25"
        ? 300
        : d === "2025-12-27"
          ? 275
          : w === 0 || w === 6
            ? 250
            : w === 3
              ? 100
              : 50;
  reports.push(
    day(d, [
      ["소금빵", q],
      ["단팥빵", q],
    ]),
  );
}
// 올해 — 목요일 소금빵 20 · 단팥빵 10(할인 2) / 주말 80 · 40 / 그 밖 평일 15 · 8 · 피칸무화과베이글(11-30 단종)이 판매 자료에 남아 있어도 뺌
// · 명란소금빵은 10-25 부터 판 빵 (예전 규칙은 성탄을 10-09 하루와 견줘 이 빵이 빠졌음)
for (const d of dayRange("2026-10-20", "2026-12-20")) {
  const w = new Date(`${d}T00:00:00Z`).getUTCDay();
  const weekend = w === 0 || w === 6;
  const bread: [string, number][] = weekend
    ? [
        ["소금빵", 80],
        ["단팥빵", 40],
      ]
    : w === 4
      ? [
          ["소금빵", 20],
          ["단팥빵", 10],
        ]
      : [
          ["소금빵", 15],
          ["단팥빵", 8],
        ];
  if (d >= "2026-12-07") bread.push(["피칸무화과베이글", 6]);
  if (d >= "2026-10-25") bread.push(["명란소금빵", weekend ? 20 : 6]);
  reports.push(day(d, bread, w === 4 && !weekend ? { 단팥빵: 2 } : {}));
}
const board = new Board(reports);

describe("특별한 날 — 어느 날 · 작년 어느 날과 견주나", () => {
  it("연말 · 연초(12-24 ~ 1-17 — 작년 1월 둘째 주까지 늘었음) · 평일 공휴일만 · 12-24 부터", () => {
    expect(
      [
        "2026-12-23",
        "2026-12-24",
        "2026-12-25",
        "2026-12-26",
        "2026-12-31",
        "2027-01-02",
        "2027-01-03",
        "2027-01-17",
        "2027-01-18",
        "2027-03-01",
      ].map(isSpecialDay),
    ).toEqual([false, true, true, true, true, true, true, true, false, true]);
    expect(isSpecialDay("2025-12-24")).toBe(false); // 규칙 전 (지난 계획은 그대로)
  });
  it("날짜가 정해진 날은 작년 같은 날짜 · 기간 안 보통 날은 364일 전(같은 요일) · 그 날이 날짜가 정해진 날이면 같은 날짜 · 음력 휴일은 같은 이름", () => {
    expect(specialLastYear("2026-12-24")).toBe("2025-12-24"); // 목 ↔ 작년 수 (이브)
    expect(specialLastYear("2026-12-25")).toBe("2025-12-25"); // 금 ↔ 작년 목 (성탄)
    expect(specialLastYear("2026-12-26")).toBe("2025-12-27"); // 토 ↔ 작년 토 (작년 12-26 은 금요일)
    expect(specialLastYear("2026-12-30")).toBe("2025-12-30"); // 364일 전이 작년 12-31 이라 같은 날짜로
    expect(specialLastYear("2027-01-01")).toBe("2026-01-01");
    expect(specialLastYear("2027-02-08")).toBe("2026-02-18"); // 설날 다음날 (음력 — 같은 이름)
  });
  it("견줄 날 — 평일 공휴일은 주말, 나머지는 같은 요일 · 특별 기간 · 공휴일 빼고 4번", () => {
    expect(specialBaseDays(board, "2026-12-24", "2026-12-20")).toEqual([
      "2026-12-17",
      "2026-12-10",
      "2026-12-03",
      "2026-11-26",
    ]);
    expect(specialBaseDays(board, "2026-12-25", "2026-12-20")).toEqual([
      "2026-12-20",
      "2026-12-19",
      "2026-12-13",
      "2026-12-12",
    ]);
    expect(specialBaseDays(board, "2025-12-25", "2025-12-24")).toEqual([
      "2025-12-21",
      "2025-12-20",
      "2025-12-14",
      "2025-12-13",
    ]);
  });
  it("작년 배수 = 작년 그날 ÷ 작년 견줄 날 평균", () => {
    expect(specialFactor(board, "2026-12-24")?.factor).toBeCloseTo(1.5);
    expect(specialFactor(board, "2026-12-25")?.factor).toBeCloseTo(1.2);
    expect(specialFactor(board, "2026-12-26")?.factor).toBeCloseTo(1.1);
  });
});

describe("특별한 날 계획 — 빵마다 올해 견줄 날 수요 × 작년 배수", () => {
  it("이브: 소금빵 20 × 1.5 = 30 · 단팥빵 수요 9(정가 8 + 할인 2 × 0.5) × 1.5 = 13.5 → 14 · 단종 빵은 뺌", () => {
    const st = specialStep(board, {}, DEFAULT_LEARNED, "2026-12-21", "2026-12-20", "2026-12-24")!;
    expect(Object.fromEntries(st.items.map((i) => [i.name, i.qty]))).toMatchObject({
      소금빵: 30,
      단팥빵: 14,
    });
    expect(st.items.some((i) => i.name === "피칸무화과베이글")).toBe(false);
    expect(st.special).toMatchObject({
      ly: "2025-12-24",
      lySold: 300,
      lyBaseAvg: 200,
      base: ["2026-12-17", "2026-12-10", "2026-12-03", "2026-11-26"],
    });
    expect(st.temp).toBeUndefined(); // 기온 × 110% 는 겹쳐 곱하지 않음
  });
  it("성탄(평일 공휴일): 주말 수요 × 1.2 — 10-09 같은 '금요일 휴일'을 찾지 않음", () => {
    const st = specialStep(board, {}, DEFAULT_LEARNED, "2026-12-21", "2026-12-20", "2026-12-25")!;
    expect(Object.fromEntries(st.items.map((i) => [i.name, i.qty]))).toMatchObject({
      소금빵: 96,
      단팥빵: 48,
    });
  });
  it("특별한 날이 아니면 null (반반 규칙 그대로) · 목요일 주간안도 특별한 날만 바뀜", () => {
    expect(specialStep(board, {}, DEFAULT_LEARNED, "2026-12-17", "2026-12-16", "2026-12-23")).toBeNull();
    const wk = makeWeek(board, {}, DEFAULT_LEARNED, "2026-12-17", "2026-12-16");
    expect(wk.map((w) => [w.date, !!w.week.special])).toEqual([
      ["2026-12-21", false],
      ["2026-12-22", false],
      ["2026-12-23", false],
      ["2026-12-24", true],
      ["2026-12-25", true],
      ["2026-12-26", true],
      ["2026-12-27", true],
    ]);
  });
});

describe("특별한 날 최종안 — 예전 규칙으로 나간 주간안 · 잠정 확정", () => {
  const oldWeek = {
    madeOn: "2026-12-17",
    asOf: "2026-12-16",
    kind: "평일" as const,
    visitors: 0,
    weather: "보통",
    items: [
      { name: "소금빵", qty: 22 },
      { name: "단팥빵", qty: 11 },
    ],
    total: 33,
  };
  const line = (qty: number, at: string) => ({ qty, by: "매니저", at });
  it("주간안이 예전 규칙이면 지금 세고 빵마다 큰 쪽 (매니저가 더 올린 수량은 그대로)", () => {
    const plan: PlanDoc = { v: 2, date: "2026-12-24", week: oldWeek };
    const order: OrderDoc = {
      v: 2,
      date: "2026-12-24",
      provisional: { 소금빵: line(22, "2026-12-17T08:00:00Z"), 단팥빵: line(16, "2026-12-17T08:00:00Z") },
      final: {},
    };
    const fin = makeFinal(board, {}, DEFAULT_LEARNED, "2026-12-21", "2026-12-20", plan, order)!;
    expect(Object.fromEntries(fin.items.map((i) => [i.name, i.qty]))).toMatchObject({
      소금빵: 30,
      단팥빵: 16,
    });
    expect(fin.special?.ly).toBe("2025-12-24");
  });
  it("다시 발표한 뒤(special.at 뒤)에 한 잠정 확정은 그대로 — 매니저가 줄여도", () => {
    const week = specialStep(
      board,
      {},
      DEFAULT_LEARNED,
      "2026-12-21",
      "2026-12-20",
      "2026-12-24",
      "2026-12-21T08:00:00Z",
    )!;
    const plan: PlanDoc = { v: 2, date: "2026-12-24", week };
    const order: OrderDoc = {
      v: 2,
      date: "2026-12-24",
      provisional: { 소금빵: line(26, "2026-12-21T09:00:00Z"), 단팥빵: line(9, "2026-12-17T08:00:00Z") },
      final: {},
    };
    const fin = makeFinal(board, {}, DEFAULT_LEARNED, "2026-12-21", "2026-12-20", plan, order)!;
    expect(Object.fromEntries(fin.items.map((i) => [i.name, i.qty]))).toMatchObject({
      소금빵: 26,
      단팥빵: 14,
    });
  });
});

describe("옥수수찰빵 · 명란소금빵 · 수수부꾸미는 단종이 아님 (2026-12-21 사장님 — '빠져 있다'를 오해해 한때 단종으로 넣었다 되돌림)", () => {
  it("12-22 뒤에도 단종 아님 · 성탄 계획에 10-09 뒤에 나온 빵(명란소금빵)도 들어감", () => {
    for (const n of ["옥수수찰빵(3EA)", "명란소금빵", "흑미로만든수수부꾸미"])
      expect(isDiscontinued(n, "2026-12-25")).toBe(false);
    const st = specialStep(board, {}, DEFAULT_LEARNED, "2026-12-21", "2026-12-20", "2026-12-25")!;
    expect(st.items.find((i) => i.name === "명란소금빵")?.qty).toBe(24); // 주말 20 × 1.2
  });
});

describe("기간이 끝난 뒤 보통 날 — 반반 · 추세에서 특별 기간 날을 건너뜀 (2026-12-21 '놓친 곳 확인')", () => {
  // 월요일마다 판매 — 특별 기간(12-28 · 1-4 · 1-11)은 크게 늘었음
  const mondays: DayReport[] = [
    "2026-11-30",
    "2026-12-07",
    "2026-12-14",
    "2026-12-21",
    "2026-12-28",
    "2027-01-04",
    "2027-01-11",
    "2027-01-18",
  ].map((d) => day(d, [["소금빵", d >= "2026-12-24" && d <= "2027-01-17" ? 60 : 30]]));
  const last: DayReport[] = ["2025-12-29", "2026-01-05", "2026-01-12", "2026-01-19"].map((d) =>
    day(d, [["소금빵", 30]]),
  );
  const b = new Board([...mondays, ...last]);
  it("1-25(월) 지난 같은 요일 = 1-18 · 12-21 · 12-14 · 12-07 (12-28 · 1-4 · 1-11 건너뜀)", () => {
    expect(trendPastDays(b, "2027-01-25", "2027-01-24")).toEqual([
      "2027-01-18",
      "2026-12-21",
      "2026-12-14",
      "2026-12-07",
    ]);
  });
  it("규칙 전 날(2026-01-19)은 예전 그대로 — 건너뛰지 않음", () => {
    expect(trendPastDays(b, "2026-01-26", "2026-01-25")).toEqual([
      "2026-01-19",
      "2026-01-12",
      "2026-01-05",
      "2025-12-29",
    ]);
  });
});

describe("발표된 마지막 날 (2026-12-21 사장님 — 매주 목요일에 다음 주 1주치)", () => {
  it("목요일 아침 6시 전까지는 이번 주 일요일 · 그 뒤는 다음 주 일요일", () => {
    expect(announcedUntil({ date: "2026-12-21", time: "16:00" })).toBe("2026-12-27");
    expect(announcedUntil({ date: "2026-12-24", time: "05:59" })).toBe("2026-12-27");
    expect(announcedUntil({ date: "2026-12-24", time: "06:00" })).toBe("2027-01-03");
    expect(announcedUntil({ date: "2026-12-27", time: "20:00" })).toBe("2027-01-03");
  });
});

describe("방학 보정 (2026-12-21 사장님 — 12월 마지막 주 · 1월 1 ~ 2주는 방학)", () => {
  // 작년: 성탄 전 한 주 평일 손님(음료 잔) 1.2배 · 12-29(월) 빵 200 (다른 월요일 100 → 2배)
  // 올해: 성탄 전 한 주 평일 손님 1.08배 → 보정 0.9 · 월요일 빵 50
  const rs: DayReport[] = [];
  for (const d of dayRange("2025-11-01", "2025-12-31")) {
    const ramp = d >= "2025-12-17" && d <= "2025-12-23";
    rs.push(day(d, [["소금빵", d === "2025-12-29" ? 200 : 100]], {}, ramp ? 120 : 100));
  }
  const ty = (cupsRamp: number) =>
    new Board([
      ...rs,
      ...dayRange("2026-11-01", "2026-12-23").map((d) =>
        day(d, [["소금빵", 50]], {}, d >= "2026-12-17" ? cupsRamp : 100),
      ),
    ]);
  it("올해 증가 ÷ 작년 증가 = 1.08 ÷ 1.2 = 0.9 → 12-28(월) 빵 50 × 2 × 0.9 = 90", () => {
    const b = ty(108);
    const adj = vacationAdj(b, "2026-12-28", "2026-12-23")!;
    expect(adj.k).toBeCloseTo(0.9);
    expect(adj.tyDays).toEqual(["2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22", "2026-12-23"]);
    const st = specialStep(b, {}, DEFAULT_LEARNED, "2026-12-24", "2026-12-23", "2026-12-28")!;
    expect(st.items.find((i) => i.name === "소금빵")?.qty).toBe(90);
    expect(st.special).toMatchObject({ raw: 2, adj: { k: expect.closeTo(0.9) } });
  });
  it("주말 · 이브 · 성탄 · 공휴일은 보정하지 않음 · 올해 그 주 실적이 아직 없으면 보정 없음 · 0.7 ~ 1.2 안으로", () => {
    const b = ty(108);
    for (const d of ["2026-12-24", "2026-12-25", "2026-12-26", "2027-01-01"])
      expect(vacationAdj(b, d, "2026-12-23")).toBeNull();
    expect(vacationAdj(b, "2026-12-31", "2026-12-23")).not.toBeNull();
    expect(vacationAdj(b, "2026-12-28", "2026-12-16")).toBeNull();
    expect(vacationAdj(ty(60), "2026-12-28", "2026-12-23")!.k).toBe(0.7);
    expect(vacationAdj(ty(200), "2026-12-28", "2026-12-23")!.k).toBe(1.2);
  });
});

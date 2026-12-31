import { describe, expect, it } from "vitest";
import { Board, sampleReports, sectorTrend, sectorVerdict, weekday, type DayReport, type SectorTrendWeek } from "../src";

/* 2026-12-31 사장님 — "각 섹터 클릭시 시장 흐름 월, 년 시장 판단을 해볼 그래프 · 표 · ± 수치 · 성장, 하락, 유지 등 유의미성 분석"
   판단 = 최근 12주 작년 같은 주(364일 전) 대비 변화의 평균 · 흔들림 범위(평균 ± 표준오차 × 2) — 숫자는 모두 지어낸 것 */
const wk = (chg: (number | null)[], skip: Record<number, string> = {}): SectorTrendWeek[] =>
  chg.map((c, i) => ({ from: `2026-01-${String(i + 1).padStart(2, "0")}`, to: "", ty: c == null ? null : 100 * (1 + c), ly: c == null ? null : 100, chg: c, ...(skip[i] ? { skip: skip[i] } : {}) }));

describe("판단 (sectorVerdict)", () => {
  it("12주 내내 +18 ~ +22% → 유의미한 성장 · 평균 약 +20%", () => {
    const v = sectorVerdict(wk([0.18, 0.22, 0.2, 0.19, 0.21, 0.2, 0.18, 0.22, 0.2, 0.19, 0.21, 0.2]), "바리스타");
    expect(v.kind).toBe("성장");
    expect(v.pct!).toBeGreaterThan(0.19);
    expect(v.pct!).toBeLessThan(0.21);
    expect(v.lo!).toBeGreaterThan(0);
    expect([v.n, v.up, v.down]).toEqual([12, 12, 0]);
    expect(v.lines[0]).toContain("유의미한 성장");
  });
  it("오르내림이 섞여 0 근처 → 유지 (흔들림 범위가 0 을 넘음)", () => {
    const v = sectorVerdict(wk([0.06, -0.05, 0.04, -0.06, 0.05, -0.04, 0.03, -0.05, 0.06, -0.03, 0.02, -0.04]), "기타");
    expect(v.kind).toBe("유지");
    expect(v.lo! < 0 && v.hi! > 0).toBe(true);
    expect(v.lines[0]).toContain("변동 범위 안 — 유지");
  });
  it("꾸준히 조금(+1%)만 늘면 흔들림이 작아도 3% 못 미쳐 유지", () => {
    const v = sectorVerdict(wk(Array.from({ length: 12 }, (_, i) => 0.01 + (i % 2 ? 0.001 : -0.001))), "바리스타");
    expect(v.kind).toBe("유지");
  });
  it("−10% 안팎 → 유의미한 하락 · 최근 4주가 더 떨어지면 '내림세가 빨라짐'", () => {
    const v = sectorVerdict(wk([-0.06, -0.07, -0.05, -0.06, -0.07, -0.06, -0.05, -0.06, -0.15, -0.16, -0.14, -0.15]), "키친");
    expect(v.kind).toBe("하락");
    expect(v.pace).toBe("가속");
    expect(v.lines[1]).toContain("내림세가 빨라짐");
  });
  it("뺀 주(설 · 추석 · 구성 바뀜)는 판단에 넣지 않음 · 6주 안 되면 판단 보류", () => {
    const skip = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i, "설 · 추석이 한쪽 주에만 있음"]));
    const v = sectorVerdict(wk([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.02, 0.01, 0.03, 0.02], skip), "바리스타");
    expect(v.kind).toBe("판단 보류");
    expect([v.n, v.skipped]).toEqual([4, 8]);
    expect(v.lines[0]).toContain("4주뿐이라 판단을 미룹니다 — 6주 이상 필요");
  });
  it("작년 자료가 없는 주(chg null)도 빼고 셈", () => {
    const v = sectorVerdict(wk([null, null, 0.1, 0.12, 0.11, 0.1, 0.09, 0.1, 0.11, 0.1, 0.12, 0.1]), "바리스타");
    expect(v.n).toBe(10);
    expect(v.kind).toBe("성장");
  });
});

describe("섹터 시장 흐름 (sectorTrend) — 견본 자료", () => {
  // 바리스타만 올해 1.2 배 (지어낸 성장)
  const grow = (rs: DayReport[]) =>
    rs.map((r) =>
      r.date >= "2026-01-01" && r.cafe ? { ...r, cafe: { ...r.cafe, sectors: { ...r.cafe.sectors, 바리스타: Math.round(r.cafe.sectors.바리스타 * 1.2) } } } : r,
    );
  const base = new Board(sampleReports("2025-01-01", "2026-12-30"));
  const board = new Board(grow(sampleReports("2025-01-01", "2026-12-30")));
  const date = "2026-12-30";

  it("달 13개(작년 12월 ~ 이번 달) · 이번 달은 1일 ~ 마감일 · 작년 같은 달은 달력 같은 날", () => {
    const t = sectorTrend(board, "바리스타", date);
    expect(t.months.length).toBe(13);
    expect(t.months[0].month).toBe("2025-12");
    expect(t.months[0].ly).toBeNull(); // 2024 자료 없음
    const last = t.months[12];
    expect([last.month, last.from, last.to, last.partial]).toEqual(["2026-12", "2026-12-01", "2026-12-30", true]);
    expect(last.ly).not.toBeNull();
    expect(t.unit).toBe("원");
  });
  it("주 12개 = 월 ~ 일, 마감일 앞 일요일까지 · 작년 같은 주 = 364일 전", () => {
    const t = sectorTrend(board, "바리스타", date);
    expect(t.weeks.length).toBe(12);
    expect(t.weeks[11].to).toBe("2026-12-27");
    for (const w of t.weeks) {
      expect(weekday(w.from)).toBe(1);
      expect(weekday(w.to)).toBe(0);
    }
  });
  it("바리스타 1.2 배 → 견본 그대로보다 판단 % 가 약 20%p 높고 유의미한 성장 · 해 누계 ±% 도 오름", () => {
    const g = sectorTrend(board, "바리스타", date);
    const b = sectorTrend(base, "바리스타", date);
    expect(g.verdict.kind).toBe("성장");
    const ratio = (1 + g.verdict.pct!) / (1 + b.verdict.pct!);
    expect(ratio).toBeGreaterThan(1.18);
    expect(ratio).toBeLessThan(1.22);
    const yG = g.years.find((y) => y.year === "2026")!;
    const yB = b.years.find((y) => y.year === "2026")!;
    expect(yG.partial).toBe(true);
    expect((1 + yG.chg!) / (1 + yB.chg!)).toBeCloseTo(1.2, 1);
    // 달 ±% 도 같은 만큼
    const mG = g.months[11];
    const mB = b.months[11];
    expect((1 + mG.chg!) / (1 + mB.chg!)).toBeCloseTo(1.2, 1);
  });
  it("베이커리 · 키친 — 키친 메뉴가 들어온 2025-09 ~ 11 과 견주는 달은 '견주지 않음' · 둘의 합계 판단을 함께", () => {
    for (const box of ["베이커리", "키친"] as const) {
      const t = sectorTrend(board, box, date);
      const broken = t.months.filter((m) => m.broken).map((m) => m.month);
      expect(broken).toEqual(["2026-09", "2026-10", "2026-11"]);
      expect(t.pair?.label).toBe("베이커리 + 키친 합계");
      // 마감일 12-30 이면 최근 12주 가운데 작년 9 ~ 11월과 겹친 주가 많아 따로는 보류 → 합계 판단으로 안내
      expect(t.verdict.kind).toBe("판단 보류");
      expect(t.verdict.lines[1]).toContain("'베이커리 + 키친 합계' 판단으로 보세요");
      expect(t.pair!.verdict.n).toBeGreaterThanOrEqual(6);
      expect(t.years.find((y) => y.year === "2026")?.broken).toBeTruthy();
    }
    expect(sectorTrend(board, "바리스타", date).pair).toBeUndefined();
  });
  it("설 · 추석이 한쪽 주에만 있는 주는 뺌 — 2026 추석 주(9/21 ~ 27) · 작년 추석 주와 겹친 2026-10-05 ~ 11", () => {
    const t = sectorTrend(board, "바리스타", "2026-10-11");
    const skip = t.weeks.filter((w) => w.skip).map((w) => w.from);
    expect(skip).toContain("2026-09-21");
    expect(skip).toContain("2026-10-05");
    expect(t.verdict.skipped).toBe(skip.length);
  });
  it("설 · 추석이 한쪽 달에만 든 달은 표시하고 지난 12달 판단에서 뺌 — 26년 1 · 2 · 9 · 10월", () => {
    const t = sectorTrend(board, "바리스타", date);
    expect(t.months.filter((m) => m.lunar).map((m) => [m.month, m.lunar])).toEqual([
      ["2026-01", "설이 작년 같은 달에만 있음"],
      ["2026-02", "설이 올해 달에만 있음"],
      ["2026-09", "추석이 올해 달에만 있음"],
      ["2026-10", "추석이 작년 같은 달에만 있음"],
    ]);
    expect([t.monthVerdict.n, t.monthVerdict.skipped]).toEqual([8, 4]);
    expect(t.monthVerdict.lines[0]).toContain("(4달은 뺌 — 설이 작년 같은 달에만 있음");
  });
  it("지난 12달 판단도 1.2 배를 그대로 · 12달 · 12주가 같은 쪽이면 '흐름이 이어짐'", () => {
    const g = sectorTrend(board, "바리스타", date);
    const b = sectorTrend(base, "바리스타", date);
    expect(g.monthVerdict.kind).toBe("성장");
    expect((1 + g.monthVerdict.pct!) / (1 + b.monthVerdict.pct!)).toBeCloseTo(1.2, 2);
    expect(g.turn).toContain("성장 흐름이 이어짐");
  });
  it("올해 내내 줄다가 10월부터 늘면 — 12달은 유지 · 12주는 성장 → '흐름이 오름으로 바뀌는 중'", () => {
    const turnBoard = new Board(
      sampleReports("2025-01-01", "2026-12-30").map((r) =>
        r.cafe && r.date >= "2026-01-01"
          ? { ...r, cafe: { ...r.cafe, sectors: { ...r.cafe.sectors, 바리스타: Math.round(r.cafe.sectors.바리스타 * (r.date >= "2026-10-01" ? 1.25 : 0.8)) } } }
          : r,
      ),
    );
    const t = sectorTrend(turnBoard, "바리스타", date);
    expect(t.verdict.kind).toBe("성장");
    expect(t.monthVerdict.pct!).toBeLessThan(0);
    expect(t.turn).toContain("흐름이 오름으로 바뀌는 중");
  });
  it("키즈입장은 입장객(명)으로 · 기타도 판단이 나옴", () => {
    const k = sectorTrend(board, "키즈입장료", date);
    expect(k.unit).toBe("명");
    expect(k.monthVerdict.lines.some((l) => l.includes("입장객 수로 봄"))).toBe(true);
    const e = sectorTrend(board, "기타", date);
    expect(["성장", "하락", "유지", "판단 보류"]).toContain(e.verdict.kind);
    expect(e.weeks.length).toBe(12);
  });
});

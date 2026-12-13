import { describe, expect, it } from "vitest";
import {
  asOrder,
  Board,
  breadTotals,
  DAY_FINAL_TIME,
  dayResult,
  EXTRA_FROM,
  extraQty,
  floorCopy,
  HOURS,
  KITCHEN_BREAD,
  producedOf,
  stepOf,
  type DayReport,
  type OrderDoc,
  type PlanDoc,
  type StorePart,
} from "../src";

/* 2026-12-13 사장님 — 생산한 날 기입: 폐기(생산실패) · 추가 생산
   칸 하나에 [− 폐기 / + 추가]를 골라 수량을 적음 (저장은 fail · extra 따로)
   제빵 매니저가 15 ~ 17시에 적은 수량이 그날 최종 생산 = 작업지시 + 추가 → 마감 자료(판매)와 견줌
   남음 · 폐기 = 최종 생산 − 생산실패 − 판매 · 최종 생산보다 더 팔렸으면 '더 팔림'(기입이 빠졌거나 POS 이름이 다름) */
const H = () => HOURS.map(() => 0);
function day(date: string, bread: [string, number][], half: Record<string, number> = {}, platters = 0): DayReport {
  const cafe = {
    v: 1, store: "cafe", date, basis: "receipt", file: "t.xls", sheetNet: 0, posNet: 0, voucher: 0,
    sectors: { 바리스타: 0, 베이커리: 0, 키친: 0, 기타: 0 }, cups: 100, teams: 0, teamSizes: [0, 0, 0, 0, 0, 0],
    hourly: { sectors: { 바리스타: H(), 베이커리: H(), 키친: H(), 기타: H() }, cups: H(), teams: H() },
    products: [...bread.map(([n, q]) => [n, "베이커리", q, q * 4000] as [string, string, number, number]), ...(platters ? [["시그니처 플래터", "키친", platters, platters * 29000] as [string, string, number, number]] : [])],
    refunds: { receipts: 0, lines: 0, unmatched: 0, amount: 0 }, kids: null,
    bakeryHalfBy: half,
  } as unknown as StorePart;
  return { date, cafe };
}
const D = "2026-12-14";
const st = { madeOn: "2026-12-11", asOf: "2026-12-10", kind: "평일" as const, visitors: 0, weather: "", total: 40 };
const planOf = (date: string, items: [string, number][]): PlanDoc => ({ v: 2, date, final: { ...st, items: items.map(([name, qty]) => ({ name, qty, base: qty })) } });
const L = (qty: number) => ({ qty, by: "매니저", at: "2026-12-14T07:00:00Z" });
const lines = (m: Record<string, number>) => Object.fromEntries(Object.entries(m).map(([n, q]) => [n, L(q)]));
const orderOf = (date: string, fail: Record<string, number>, extra?: Record<string, number>): OrderDoc => ({ v: 2, date, provisional: {}, final: {}, fail: lines(fail), ...(extra ? { extra: lines(extra) } : {}) });
const plan = planOf(D, [["소금빵", 20], ["몽블랑", 10], ["시나몬롤", 10]]);

describe("추가 생산 — 문서 · 현장 복사본", () => {
  it("확정 문서에 추가 줄을 그대로 둠 (없으면 칸도 없음) · 현장 복사본에는 수량 · 시각만", () => {
    const o = asOrder(orderOf(D, {}, { 소금빵: 5 }))!;
    expect(o.extra).toEqual({ 소금빵: L(5) });
    expect("extra" in asOrder({ v: 2, date: D, provisional: {}, final: {} })!).toBe(false);
    expect(floorCopy(null, o).order!.extra).toEqual({ 소금빵: { qty: 5, by: "", at: L(5).at } });
    expect("extra" in floorCopy(null, asOrder(orderOf(D, { 소금빵: 1 }))!).order!).toBe(false);
  });
  it("이름이 바뀐 빵은 그날 이름으로 · 단종된 빵은 뺌 (실패 줄과 같게)", () => {
    const o = asOrder(orderOf("2026-12-14", {}, { 저당팥빵: 2, 피칸무화과베이글: 3 }))!;
    expect(o.extra).toEqual({ 단팥빵: L(2) });
  });
  it("빵마다 추가 수 — 0 은 빼고, 새 이름으로 묶을 수 있음", () => {
    const o = orderOf("2026-11-01", {}, { 인절미팥빵: 2, 소금빵: 0 });
    expect([...extraQty(o)]).toEqual([["인절미팥빵", 2]]);
    expect([...extraQty(o, true)]).toEqual([["단팥빵", 2]]);
    expect(extraQty(null).size).toBe(0);
  });
  it("기입 시각 안내 15 ~ 17시 · 더 팔림 표시는 12-14 부터", () => {
    expect(DAY_FINAL_TIME).toEqual(["15:00", "17:00"]);
    expect(EXTRA_FROM).toBe("2026-12-14");
  });
});

describe("추가 생산 — 그날 최종 생산 = 작업지시 + 추가 → 마감 자료와 견줌", () => {
  it("소금빵 지시 20 + 추가 5 = 최종 25 · 폐기 2 · 판매 20 → 남음 3 · 생산 25", () => {
    const r = dayResult(new Board([day(D, [["소금빵", 20], ["몽블랑", 10], ["시나몬롤", 10]])]), D, plan, orderOf(D, { 소금빵: 2 }, { 소금빵: 5 }));
    const s = r.find((x) => x.name === "소금빵")!;
    expect([s.made, s.extra, s.fail, s.sold, s.waste, s.over, producedOf(s)]).toEqual([25, 5, 2, 20, 3, undefined, 25]);
    // 추가를 안 적은 빵은 0 (추가를 적은 날만 칸이 생김)
    expect(r.find((x) => x.name === "몽블랑")!.extra).toBe(0);
    // 같은 요일 칸: 판매 시작 23 중 3개 남음 → −1
    expect(stepOf(s, D)).toBe(-1);
  });
  it("추가 없이 지시보다 더 팔리면 '더 팔림' — 기입한 최종 생산(지시 − 폐기)과 견줌", () => {
    const r = dayResult(new Board([day(D, [["소금빵", 24], ["몽블랑", 9]])]), D, plan, orderOf(D, { 소금빵: 1 }));
    const s = r.find((x) => x.name === "소금빵")!;
    // 지시 20 − 폐기 1 = 판매 시작 19 → 24 팔림 = 5 더 팔림 (남음 0 · 생산 = 판매 + 폐기 = 25)
    expect([s.made, s.waste, s.over, producedOf(s)]).toEqual([20, 0, 5, 25]);
    expect("extra" in s).toBe(false);
    expect("over" in r.find((x) => x.name === "몽블랑")!).toBe(false);
    // 추가 5 를 적으면 더 팔림이 없어짐
    const fixed = dayResult(new Board([day(D, [["소금빵", 24], ["몽블랑", 9]])]), D, plan, orderOf(D, { 소금빵: 1 }, { 소금빵: 5 })).find((x) => x.name === "소금빵")!;
    expect([fixed.made, fixed.waste, fixed.over, producedOf(fixed)]).toEqual([25, 0, undefined, 25]);
  });
  it("폐기는 최종 생산(지시 + 추가)까지 적을 수 있음 — 몽블랑 지시 10 + 추가 4 · 폐기 12 → 판매 시작 2", () => {
    const r = dayResult(new Board([day(D, [["몽블랑", 2]])]), D, plan, orderOf(D, { 몽블랑: 12 }, { 몽블랑: 4 }));
    const m = r.find((x) => x.name === "몽블랑")!;
    expect([m.made, m.fail, m.waste, m.soldOut, producedOf(m)]).toEqual([14, 12, 0, true, 14]);
    // 최종 생산보다 많이 적힌 폐기는 최종 생산까지만
    const big = dayResult(new Board([day(D, [])]), D, plan, orderOf(D, { 몽블랑: 99 }, { 몽블랑: 4 })).find((x) => x.name === "몽블랑")!;
    expect(big.fail).toBe(14);
  });
  it("작업지시에 없던 빵을 더 구웠으면 추가 수량이 그날 생산", () => {
    const r = dayResult(new Board([day(D, [["바게트", 4]])]), D, plan, orderOf(D, {}, { 바게트: 6 }));
    const b = r.find((x) => x.name === "바게트")!;
    expect([b.made, b.extra, b.sold, b.waste]).toEqual([6, 6, 4, 2]);
  });
  it("합계 — 총 생산 = 정가 + 할인 + 생산실패 + 폐기 (추가가 들어 있음) · 추가 · 더 팔림 합", () => {
    const r = dayResult(new Board([day(D, [["소금빵", 20], ["몽블랑", 12], ["시나몬롤", 8]], { 소금빵: 4 })]), D, plan, orderOf(D, { 소금빵: 2 }, { 소금빵: 5, 시나몬롤: 0 }));
    const t = breadTotals(r);
    // 소금빵 25(추가 5) − 폐기 2 − 판매 20 = 남음 3 · 몽블랑 10 에 12 팔림 = 더 팔림 2 · 시나몬롤 10 − 8 = 남음 2
    expect(t).toEqual({ made: 20 + 12 + 8 + 2 + 5, full: 36, half: 4, waste: 5, platter: 0, fail: 2, extra: 5, over: 2 });
    expect(t.made).toBe(t.full + t.half + t.waste! + t.fail);
  });
  it("키친용 모닝빵을 더 구웠으면 플래터에 쓸 우유모닝빵이 그만큼 줄어듦 (휴일 키친용 5 + 추가 1 = 플래터 18개분)", () => {
    const sat = "2026-12-19";
    const p: PlanDoc = { v: 2, date: sat, final: { ...st, kind: "휴일", items: [{ name: "우유모닝빵", qty: 24, base: 24 }] } };
    // 플래터 20개 → 키친용 6개 × 3 = 18 · 모자란 2개분 → 우유모닝빵 1개
    const r = dayResult(new Board([day(sat, [["우유모닝빵", 20]], {}, 20)]), sat, p, orderOf(sat, {}, { [KITCHEN_BREAD]: 1 }));
    expect(r.find((x) => x.name === "우유모닝빵")!.platter).toBe(1);
    expect(r.some((x) => x.name === KITCHEN_BREAD)).toBe(false);
  });
});

/* 예약 실행이 할 일이 있나 (planNeed — 2026-12-24 클라우드 무료 읽기 한도) — 지어낸 계획 · 확정 */
import { describe, expect, it } from "vitest";
import type { OrderDoc, PlanDoc, PlanStep } from "@report/core";
import { planNeed } from "../src/planNeed";

const THU = "2026-12-31"; // 목요일 — 다음 주 월요일 2027-01-04
const FRI = "2027-01-01";
const step = (madeOn: string, extra: Partial<PlanStep> = {}): PlanStep => ({ madeOn, asOf: madeOn, kind: "평일", visitors: 0, weather: "", items: [], total: 0, ...extra }) as PlanStep;

function io(plans: Record<string, PlanDoc>, orders: Record<string, OrderDoc> = {}, temps: Record<string, unknown> = {}) {
  const seen: string[] = [];
  return {
    seen,
    io: {
      plan: async (d: string) => (seen.push(`plan ${d}`), plans[d] || null),
      order: async (d: string) => (seen.push(`order ${d}`), orders[d] || null),
      temps: async () => (seen.push("temps"), temps),
    },
  };
}
const week = (d: string, madeOn: string, extra: Partial<PlanStep> = {}): PlanDoc => ({ v: 2, date: d, week: step(madeOn, extra) });

describe("planNeed", () => {
  it("목요일 — 다음 주 주간안을 오늘 아직 안 셌으면 할 일", async () => {
    expect((await planNeed(io({}).io, THU, true)).need).toBe(true);
    expect((await planNeed(io({ "2027-01-04": week("2027-01-04", "2026-12-24") }).io, THU, true)).need).toBe(true);
  });

  it("목요일 새벽 — 오늘 셌고 기온 기다림 없으면 할 일 없음", async () => {
    const r = await planNeed(io({ "2027-01-04": week("2027-01-04", THU) }).io, THU, true);
    expect(r).toEqual({ need: false, why: "주간 잠정안 이미 셈" });
  });

  it("목요일 — 기온 기다림 날에 예보가 나왔고 잠정 확정 전이면 할 일, 확정했거나 예보 없으면 아님", async () => {
    const plans = { "2027-01-04": week("2027-01-04", THU), "2027-01-10": week("2027-01-10", THU, { temp: { max: null, min: null, up: null, pending: true } } as Partial<PlanStep>) };
    expect((await planNeed(io(plans, {}, { "2027-01-10": { max: 3, min: -5 } }).io, THU, true)).need).toBe(true);
    expect((await planNeed(io(plans, {}, {}).io, THU, true)).need).toBe(false);
    const ord: Record<string, OrderDoc> = { "2027-01-10": { v: 2, date: "2027-01-10", provisional: { 소금빵: { qty: 10, by: "매니저", at: "" } }, final: {} } as OrderDoc };
    expect((await planNeed(io(plans, ord, { "2027-01-10": { max: 3, min: -5 } }).io, THU, true)).need).toBe(false);
  });

  it("매일 — 3일 뒤 주간안이 있고 최종안을 오늘 안 셌으면 할 일", async () => {
    const t = "2027-01-04"; // FRI + 3
    expect((await planNeed(io({ [t]: week(t, "2026-12-31") }).io, FRI, false)).need).toBe(true);
    // 다른 날 셈 최종안(특별한 날 다시 발표 등)은 오늘 다시
    expect((await planNeed(io({ [t]: { ...week(t, "2026-12-31"), final: step("2026-12-30") } }).io, FRI, false)).need).toBe(true);
  });

  it("매일 — 최종안을 오늘 이미 셌거나 주간안이 없으면 할 일 없음 (전체 자료를 읽지 않음)", async () => {
    const t = "2027-01-04";
    const a = io({ [t]: { ...week(t, "2026-12-31"), final: step(FRI) } });
    expect(await planNeed(a.io, FRI, false)).toEqual({ need: false, why: "최종안 오늘 이미 셈" });
    expect(a.seen).toEqual([`plan ${t}`]);
    expect(await planNeed(io({}).io, FRI, false)).toEqual({ need: false, why: "3일 뒤 주간안 없음" });
  });

  it("목요일 낮 — 주간안은 끝났어도 최종안이 남았으면 할 일", async () => {
    const t = "2027-01-03"; // THU + 3
    const r = await planNeed(io({ "2027-01-04": week("2027-01-04", THU), [t]: week(t, "2026-12-24") }).io, THU, false);
    expect(r).toEqual({ need: true, why: "최종안" });
  });
});

import { describe, expect, it } from "vitest";
import { bankCounts, bankOf, kstHm } from "../src/data/bank";

// 일마감 전 계좌입출금 (2026-12-31) — 지어낸 숫자
const ok = () => ({
  v: 1,
  date: "2026-12-31",
  at: "2026-12-31T05:10:00.000Z",
  lastSmsAt: "2026-12-31T05:02:00.000Z",
  phoneAt: "2026-12-31T05:09:00.000Z",
  in: 1500,
  out: 300,
  accounts: [
    { bank: "nh", name: "농협은행", tail: "12", unset: false, items: [["09:47", "in", 1000], ["11:02", "out", 300]], in: 1000, out: 300 },
    { bank: "shinhan", name: "신한은행", tail: "34", unset: true, items: [["13:15", "in", 500]], in: 500, out: 0 },
  ],
});
const doc = (bank: unknown, date = "2026-12-31") => ({ date, bank: bank === undefined ? undefined : { p: bank } }) as never;

describe("bankOf — live 문서의 bank 칸 검사", () => {
  it("맞는 모양은 그대로 · 건수", () => {
    const b = bankOf(doc(ok()), "2026-12-31")!;
    expect(b.accounts).toHaveLength(2);
    expect(b.accounts[1].unset).toBe(true);
    expect(bankCounts(b)).toEqual({ in: 2, out: 1 });
  });
  it("계좌번호가 없는 문자 (끝자리 빈칸)도 받음", () => {
    const x = ok();
    x.accounts[1].tail = "";
    expect(bankOf(doc(x), "2026-12-31")!.accounts[1].tail).toBe("");
  });
  it("칸이 없거나 날짜가 다르면 null", () => {
    expect(bankOf(doc(undefined), "2026-12-31")).toBeNull();
    expect(bankOf(doc(ok()), "2026-12-30")).toBeNull();
    expect(bankOf(null, "2026-12-31")).toBeNull();
  });
  it("모양이 틀리면 통째로 null (목록에 없는 은행 이름 · 금액 음수 · 시각 · 계좌 끝자리 · 너무 많음 · 합계 다름)", () => {
    const bad = (f: (x: ReturnType<typeof ok>) => void) => {
      const x = ok();
      f(x);
      return bankOf(doc(x), "2026-12-31");
    };
    expect(bad((x) => (x.accounts[0].name = "010-1234-5678"))).toBeNull();
    expect(bad((x) => (x.accounts[0].items[0][2] = -5))).toBeNull();
    expect(bad((x) => (x.accounts[0].items[0][0] = "25:00"))).toBeNull();
    expect(bad((x) => (x.accounts[0].items[0][1] = "x"))).toBeNull();
    expect(bad((x) => (x.accounts[0].tail = "123456"))).toBeNull();
    expect(bad((x) => (x.accounts = Array.from({ length: 7 }, () => x.accounts[0])))).toBeNull();
    expect(bad((x) => (x.in = 1.5))).toBeNull();
    expect(bad((x) => (x.accounts[0].in = 999))).toBeNull();
  });
  it("시각은 한국 시각 · 날이 다르면 날짜도", () => {
    expect(kstHm("2026-12-31T05:02:00.000Z", "2026-12-31")).toBe("14:02");
    expect(kstHm("2026-12-30T14:50:00.000Z", "2026-12-31")).toBe("12/30 23:50");
    expect(kstHm(null)).toBe("—");
  });
});

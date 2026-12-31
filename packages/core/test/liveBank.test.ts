/* 오늘 계좌 입출금 (마감 전) — live/{오늘} bank 조각 검사 (2026-12-31 사장님) · 숫자는 모두 지어낸 것 */
import { describe, expect, it } from "vitest";
import { checkLiveBank, liveBankOf, liveReport, type LiveBank, type LiveDoc } from "../src/live";

const D = "2026-12-31";
const ok = (): LiveBank => ({
  v: 1,
  date: D,
  at: "2026-12-31T05:00:00.000Z",
  lastSmsAt: "2026-12-31T04:47:00.000Z",
  phoneAt: "2026-12-31T04:59:00.000Z",
  in: 456780 + 120000,
  out: 55000,
  accounts: [
    { bank: "nh", name: "농협은행", tail: "57", unset: false, items: [["09:47", "in", 456780], ["11:02", "in", 120000]], in: 576780, out: 0 },
    { bank: "shinhan", name: "신한은행", tail: "6789", unset: false, items: [["10:40", "out", 55000]], in: 0, out: 55000 },
  ],
});

describe("bank 조각 검사", () => {
  it("맞는 모양 → 문제 없음 · 거래가 없어도 빈 목록 · 시각과 함께 받음 · 계좌번호 없는 계좌(\"\")", () => {
    expect(checkLiveBank(ok(), D)).toEqual([]);
    const empty: LiveBank = { v: 1, date: D, at: "2026-12-31T00:30:00.000Z", lastSmsAt: null, phoneAt: "2026-12-31T00:29:00.000Z", in: 0, out: 0, accounts: [] };
    expect(checkLiveBank(empty, D)).toEqual([]);
    const noTail = ok();
    noTail.accounts[1].tail = "";
    noTail.accounts[1].unset = true;
    expect(checkLiveBank(noTail, D)).toEqual([]);
  });
  it("틀린 모양은 까닭과 함께 — 날짜 · 정해지지 않은 칸 · 은행 이름 · 끝자리 · 시각 · 음수 · 합계 · 전화번호", () => {
    const cases: [string, (b: any) => void][] = [
      ["날짜가 다름", (b) => (b.date = "2026-12-30")],
      ["정해지지 않은 칸 (memo)", (b) => (b.memo = "x")],
      ["계좌 1: 정해지지 않은 칸 (who)", (b) => (b.accounts[0].who = "홍길동")],
      ["계좌 1: 은행 이름이 목록과 다름", (b) => (b.accounts[0].name = "농협")],
      ["계좌 2: 계좌 끝자리가 숫자 2 ~ 4자리가 아님", (b) => (b.accounts[1].tail = "110-123-456789")],
      ["계좌 1: 거래 줄 모양이 다름", (b) => (b.accounts[0].items[0][0] = "9:47")],
      ["계좌 1: 거래 줄 모양이 다름", (b) => (b.accounts[0].items[0][2] = -456780)],
      ["계좌 1: 입금 · 출금 합계가 줄 합과 다름", (b) => (b.accounts[0].in = 1)],
      ["전체 입금 · 출금 합계가 계좌 합과 다름", (b) => (b.out = 0)],
      ["계좌 목록 모양이 다름", (b) => (b.accounts = Array.from({ length: 7 }, () => b.accounts[0]))],
      ["개인정보(전화번호)", (b) => (b.at = "010-1234-5678")],
    ];
    for (const [why, mut] of cases) {
      const b = JSON.parse(JSON.stringify(ok()));
      mut(b);
      expect(checkLiveBank(b, D).join(" | ")).toContain(why);
    }
  });
  it("liveBankOf — 통과하면 조각, 틀리면 null · 까닭, 없으면 둘 다 null · 보고 계산(liveReport)에는 안 들어감", () => {
    const doc: LiveDoc = { date: D, bank: { p: ok(), at: "2026-12-31T05:00:00.000Z" } };
    expect(liveBankOf(doc, D).bank?.in).toBe(576780);
    expect(liveBankOf({ date: D }, D)).toEqual({ bank: null, problem: null });
    const bad = JSON.parse(JSON.stringify(doc));
    bad.bank.p.accounts[0].in = 0;
    const r = liveBankOf(bad, D);
    expect(r.bank).toBeNull();
    expect(r.problem).toContain("계좌 입출금:");
    expect(liveReport(doc, D).report).toBeNull();
  });
});

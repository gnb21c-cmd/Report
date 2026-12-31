/* ============================================================
   일마감 전 계좌입출금 (사장님 2026-12-31 — 알파비젼 통합 세션과 나눔)
   그룹웨어 서버가 은행 문자(법인폰 '은행문자 알림')로 읽은 그날 입출금을 b 의 live/{날짜} 문서 'bank' 칸(JSON 글)에 씀
   - 숫자 · 시각만: 은행 · 계좌 끝자리 · [시각, 입금/출금, 금액] · 합계 · 마지막 은행 문자 · 법인폰 마지막 소식
   - 거래처 · 적요 · 잔액 · 문자 원문은 없음
   ※ 모양 검사(checkLiveBank)와 타입은 알파비젼 통합이 core live.ts 에 넣음 — 들어오면 이 파일의 타입 · 검사를 그쪽으로 바꿈
   ============================================================ */
import type { LiveDoc } from "@report/core";

export type BankKind = "in" | "out";
export interface LiveBankAccount {
  bank: string;
  name: string;
  tail: string;
  /** 자금요약 줄을 아직 정하지 않은 계좌 (받는지 확인용으로 보임) */
  unset: boolean;
  /** [한국 시각 HH:MM, 입금/출금, 금액(양의 정수)] — 시각 순 */
  items: [string, BankKind, number][];
  in: number;
  out: number;
}
export interface LiveBank {
  v: 1;
  date: string;
  at: string;
  lastSmsAt: string | null;
  phoneAt: string | null;
  in: number;
  out: number;
  accounts: LiveBankAccount[];
}

const isAmt = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0 && x < 1e13;
const isIso = (x: unknown): x is string =>
  typeof x === "string" && x.length <= 40 && !Number.isNaN(Date.parse(x));
const PHONE = /01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}/;

/** live 문서의 bank 칸 → 검사를 통과한 것만 (모양이 틀리면 null — 화면에 '받지 못함') */
export function bankOf(doc: LiveDoc | null | undefined, date: string): LiveBank | null {
  const b = (doc as (LiveDoc & { bank?: unknown }) | null | undefined)?.bank as Partial<LiveBank> | undefined;
  if (!b || typeof b !== "object" || b.v !== 1 || b.date !== date || !isIso(b.at)) return null;
  if (!Array.isArray(b.accounts) || b.accounts.length > 6 || !isAmt(b.in) || !isAmt(b.out)) return null;
  const accounts: LiveBankAccount[] = [];
  for (const a of b.accounts as Partial<LiveBankAccount>[]) {
    if (
      !a ||
      typeof a.bank !== "string" ||
      typeof a.name !== "string" ||
      a.name.length > 20 ||
      PHONE.test(a.name)
    )
      return null;
    if (
      typeof a.tail !== "string" ||
      !/^\d{2,4}$/.test(a.tail) ||
      !Array.isArray(a.items) ||
      a.items.length > 400 ||
      !isAmt(a.in) ||
      !isAmt(a.out)
    )
      return null;
    const items: [string, BankKind, number][] = [];
    for (const it of a.items) {
      if (
        !Array.isArray(it) ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(it[0])) ||
        (it[1] !== "in" && it[1] !== "out") ||
        !isAmt(it[2])
      )
        return null;
      items.push([it[0], it[1], it[2]]);
    }
    accounts.push({
      bank: a.bank.slice(0, 10),
      name: a.name,
      tail: a.tail,
      unset: a.unset === true,
      items,
      in: a.in,
      out: a.out,
    });
  }
  return {
    v: 1,
    date,
    at: b.at!,
    lastSmsAt: isIso(b.lastSmsAt) ? b.lastSmsAt : null,
    phoneAt: isIso(b.phoneAt) ? b.phoneAt : null,
    in: b.in!,
    out: b.out!,
    accounts,
  };
}

/** 그날 건수 (입금 · 출금) */
export function bankCounts(b: LiveBank): { in: number; out: number } {
  let i = 0;
  let o = 0;
  for (const a of b.accounts) for (const it of a.items) it[1] === "in" ? i++ : o++;
  return { in: i, out: o };
}

/** ISO → 한국 시각 HH:MM (날이 다르면 M/D HH:MM) */
export function kstHm(iso: string | null, date?: string): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return "—";
  const k = new Date(Date.parse(iso) + 9 * 3600e3).toISOString();
  const hm = k.slice(11, 16);
  if (date && k.slice(0, 10) !== date) return `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))} ${hm}`;
  return hm;
}

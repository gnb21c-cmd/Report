/* ============================================================
   일마감 전 계좌입출금 (사장님 2026-12-31 — 알파비젼 통합 세션과 나눔)
   그룹웨어 서버가 은행 문자(법인폰 '은행문자 알림')로 읽은 그날 입출금을 b 의 live/{날짜} 문서 'bank' 칸(조각 {p, at, by})에 씀
   - 숫자 · 시각만: 은행 · 계좌 끝자리 · [시각, 입금/출금, 금액] · 합계 · 마지막 은행 문자 · 법인폰 마지막 소식
   - 거래처 · 적요 · 잔액 · 문자 원문은 없음
   모양 · 검사는 core live.ts (LiveBank · checkLiveBank · liveBankOf — 알파비젼 통합), 여기는 화면에서 쓰는 작은 도구만
   ============================================================ */
import { liveBankOf, type LiveBank, type LiveDoc } from "@report/core";

export type { LiveBank, LiveBankAccount } from "@report/core";

/** live 문서의 bank 조각 → 검사를 통과한 것만 (모양이 틀리면 null — 화면에 '모양이 맞지 않음') */
export function bankOf(doc: LiveDoc | null | undefined, date: string): LiveBank | null {
  return liveBankOf(doc, date).bank;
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

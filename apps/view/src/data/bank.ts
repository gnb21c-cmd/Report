/* ============================================================
   일마감 전 계좌입출금 (사장님 2026-12-31 — 알파비젼 통합 세션과 나눔)
   그룹웨어 서버가 은행 문자(법인폰 '은행문자 알림')로 읽은 그날 입출금을 b 의 live/{날짜} 문서 'bank' 칸(조각 {p, at, by})에 씀
   - 숫자 · 시각만: 은행 · 계좌 끝자리 · [시각, 입금/출금, 금액] · 합계 · 마지막 은행 문자 · 법인폰 마지막 소식
   - 거래처 · 적요 · 잔액 · 문자 원문은 없음
   모양 · 검사는 core live.ts (LiveBank · checkLiveBank · liveBankOf — 알파비젼 통합), 여기는 화면에서 쓰는 도구만
   은행별로 묶기 · 부호는 그룹웨어 report-view/src/BankLive.tsx (banksOf · plus · minus) 와 같게 — 사장님 기준:
   은행 칸 [농협은행] [신한은행] 따로 · 칸마다 두 줄(윗줄 입금 +금액 · 아랫줄 출금 −금액, 0 이면 부호 없이 '0원')
   ============================================================ */
import { LIVE_BANK_NAMES, liveBankOf, won, type LiveBank, type LiveDoc } from "@report/core";

export type { LiveBank, LiveBankAccount } from "@report/core";

/** 은행 칸을 보이는 첫날 — 그 앞 날은 은행 문자 자료가 없어 칸째 없음 (그룹웨어가 b 에 쓰기 시작하는 날) */
export const LIVE_BANK_FROM = "2027-01-01";

/** live 문서의 bank 조각 → 검사를 통과한 것만 (모양이 틀리면 null) */
export function bankOf(doc: LiveDoc | null | undefined, date: string): LiveBank | null {
  return liveBankOf(doc, date).bank;
}

/** 그날 은행 자료의 상태 — 첫 화면 칸 · 은행 화면이 같이 씀 */
export type BankView =
  | { state: "loading" }
  | { state: "error"; error: string }
  /** 그날 문서에 bank 조각이 없음 (아직 못 받음) */
  | { state: "none" }
  /** 조각은 있는데 모양이 틀려 뺌 */
  | { state: "bad"; problem: string }
  | { state: "ok"; bank: LiveBank };

/** 받은 live 문서 (없으면 아직 받는 중) → 상태 */
export function bankViewOf(got: { doc: LiveDoc | null; error?: string } | undefined, date: string): BankView {
  if (!got) return { state: "loading" };
  if (got.error) return { state: "error", error: got.error };
  const r = liveBankOf(got.doc, date);
  if (r.bank) return { state: "ok", bank: r.bank };
  return r.problem ? { state: "bad", problem: r.problem } : { state: "none" };
}

/** 늘 보이는 은행 칸 (문자가 없어도 0원으로) — 그 밖의 은행은 문자가 있을 때만 (그룹웨어와 같음) */
const ALWAYS = ["nh", "shinhan"];

export interface BankRow {
  time: string;
  amount: number;
  /** 계좌 끝자리 — 이 은행 계좌가 둘 이상일 때만 보임 ("" = 문자에 계좌번호 없음) */
  tail: string;
  unset: boolean;
}
export interface BankSum {
  bank: string;
  name: string;
  ins: BankRow[];
  outs: BankRow[];
  in: number;
  out: number;
  /** 이 은행 계좌가 둘 이상 (계좌 끝자리 칸을 보임) */
  many: boolean;
  /** 자금요약 줄을 아직 안 정한 계좌가 있음 */
  unset: boolean;
}

/** 계좌별 자료 → 은행별 (농협 · 신한 먼저 늘, 시각 순). 자료가 없으면 농협 · 신한 빈 칸 */
export function banksOf(bank: LiveBank | null): BankSum[] {
  const map = new Map<string, BankSum>();
  const blank = (k: string, name: string): BankSum => ({ bank: k, name, ins: [], outs: [], in: 0, out: 0, many: false, unset: false });
  for (const k of ALWAYS) map.set(k, blank(k, LIVE_BANK_NAMES[k]));
  const tails = new Map<string, Set<string>>();
  for (const a of bank?.accounts || []) {
    let b = map.get(a.bank);
    if (!b) map.set(a.bank, (b = blank(a.bank, a.name)));
    if (!tails.has(a.bank)) tails.set(a.bank, new Set());
    tails.get(a.bank)!.add(a.tail);
    if (a.unset) b.unset = true;
    for (const [time, side, amount] of a.items) (side === "in" ? b.ins : b.outs).push({ time, amount, tail: a.tail, unset: a.unset });
    b.in += a.in;
    b.out += a.out;
  }
  for (const b of map.values()) {
    b.many = (tails.get(b.bank)?.size || 0) > 1;
    b.ins.sort((x, y) => x.time.localeCompare(y.time));
    b.outs.sort((x, y) => x.time.localeCompare(y.time));
  }
  return [...map.values()];
}

/** 입금 +금액 · 출금 −금액 · 순증감 ± (0 이면 부호 없이 '0원') */
export const plus = (n: number) => (n ? `+${won(n)}` : won(0));
export const minus = (n: number) => (n ? `−${won(n)}` : won(0));
export const signed = (n: number) => (n > 0 ? `+${won(n)}` : n < 0 ? `−${won(-n)}` : won(0));

/** ISO → 한국 시각 HH:MM (날이 다르면 M/D HH:MM) */
export function kstHm(iso: string | null, date?: string): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return "—";
  const k = new Date(Date.parse(iso) + 9 * 3600e3).toISOString();
  const hm = k.slice(11, 16);
  if (date && k.slice(0, 10) !== date) return `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))} ${hm}`;
  return hm;
}

/* ---------- 특별한 날 — 작년 같은 날짜(같은 때) 배수 (2026-12-21 사장님) ----------
   "당연히 같은 평일로 계산하면 안 되는 거였지" — 반반 규칙은 작년을 같은 요일(364일 전)로만 맞춰서, 날짜가 정해진 날(이브 · 성탄 · 12-31 · 1-1)은
   해마다 요일이 바뀌어 작년 그날과 한 번도 견주지 못했음 (12-25(금) 성탄은 '금요일 휴일'만 찾다 10-09 한글날 하루로 655 — 작년 성탄 1,271).
   작년 연말(12-24 ~ 1-2)은 평일도 2 ~ 3배까지 크게 늘었고 1월 둘째 주까지 1.3 ~ 1.4배 → 이 기간(12-24 ~ 1-17)과 평일에 낀 공휴일은:

     빵마다 필요 = 올해 최근 견줄 날 4번의 수요(정가 + 할인 × 0.5, 판 날만 평균) × 작년 배수 → 올림 → 만드는 단위
     작년 배수 = 작년 같은 때 판매 ÷ 작년 그 앞 견줄 날 4번 평균 (올해 · 작년 모두 같은 '그 앞 4번 → 그날' 흐름이라 연말에 늘어나는 추세도 들어감)

   - 작년 같은 때: 날짜가 정해진 날(SPECIAL_FIXED)은 작년 같은 날짜, 평일 공휴일은 작년 같은 이름의 휴일(음력 — 설 · 추석 · 부처님오신날) · 없으면 같은 날짜,
     나머지 기간 날은 364일 전(같은 요일 — 12-26(토) ↔ 작년 12-27(토)). 364일 전이 날짜가 정해진 날이면(12-30 ↔ 작년 12-31) 같은 날짜로
   - 견줄 날: 평일 공휴일은 주말(토 · 일), 나머지는 같은 요일 — 특별 기간 · 공휴일은 빼고, 가까운 것부터 4번
   - 기온 × 110% 는 겹쳐 곱하지 않음 (작년 12월도 추웠고, 올해 견줄 날도 같은 철이라 배수 · 수요에 이미 들어 있음)
   - 지난 같은 요일 반반 · 새 빵 어림은 쓰지 않음 — 견줄 날에 판매가 없는 빵은 매니저 기입(0)
   - 기간이 끝난 뒤 보통 날의 반반 · 추세(breadTrend.ts)는 기간 날을 건너뜀 (올해 지난 같은 요일 · 작년 추세선 점 모두 — 연말에 늘어난 날이
     1월 하순 계획을 부풀리지 않게, spanSkip) */
import { breadSold, isDiscontinued } from "./breadNames";
import { demandOn } from "./breadBinary";
import { addDays, dayRange, weekday } from "./dates";
import type { Board } from "./metrics";
import { holidayName, NOT_BREAD } from "./rules";

/** 이 규칙을 쓰는 첫 날 (12-24 이브부터 — 사장님 2026-12-21 '24일부터 다시 조정해 발표') */
export const SPECIAL_FROM = "2026-12-24";
/** 연말 · 연초 특별 기간 (월-일, 해를 넘김) — 작년: 이브 1.7배 · 성탄 1.27배 · 12-29 ~ 12-31 평일 2 ~ 3배 · 1-1 1.33배 ·
    1월 첫째 · 둘째 주 평일 1.3 ~ 1.4배(1-5 ~ 1-16), 1-19 부터 12월 수준 → 1-17 까지 (2026-12-21 '놓친 곳 확인' — 처음엔 1-2 까지였음) */
export const SPECIAL_SPAN: Readonly<{ from: string; to: string }> = { from: "12-24", to: "01-17" };
/** 날짜가 정해진 특별한 날 — 작년 같은 날짜와 견줌 */
export const SPECIAL_FIXED: readonly string[] = ["12-24", "12-25", "12-31", "01-01"];
/** 견줄 날 수 · 최소 */
export const SPECIAL_BASE_DAYS = 4;
const SPECIAL_MIN_BASE = 2;

const mmdd = (d: string) => d.slice(5);
const isWeekend = (d: string) => {
  const w = weekday(d);
  return w === 0 || w === 6;
};
/** 연말 · 연초 특별 기간인가 */
export function inSpecialSpan(d: string): boolean {
  const m = mmdd(d);
  return m >= SPECIAL_SPAN.from || m <= SPECIAL_SPAN.to;
}
/** 평일에 낀 공휴일 */
export const weekdayHoliday = (d: string): boolean => !isWeekend(d) && !!holidayName(d);
/** 특별한 날 — 연말 · 연초 기간 · 평일 공휴일 (SPECIAL_FROM 부터) */
export function isSpecialDay(d: string): boolean {
  return d >= SPECIAL_FROM && (inSpecialSpan(d) || weekdayHoliday(d));
}
const restLike = (d: string) => isWeekend(d) || !!holidayName(d);

/** 그날 빵 판매 합계 (생산품이 아닌 상품 · 0 개 빼고) */
export function breadTotal(board: Board, d: string): number {
  if (!board.report(d)?.cafe) return 0;
  let t = 0;
  for (const [n, q] of breadSold(board, d, d)) if (!NOT_BREAD.has(n) && q > 0) t += q;
  return t;
}

/** 견줄 날 — 평일 공휴일이면 주말(토 · 일), 아니면 같은 요일 · 특별 기간 · 공휴일은 빼고 · asOf 까지 · 빵 판매가 있는 날, 가까운 것부터 n 번 */
export function specialBaseDays(board: Board, date: string, asOf: string, n = SPECIAL_BASE_DAYS): string[] {
  const weekendLike = weekdayHoliday(date);
  const out: string[] = [];
  for (let k = 1; out.length < n && k <= 7 * (n + 8); k++) {
    const x = addDays(date, -k);
    if (x > asOf || inSpecialSpan(x) || holidayName(x)) continue;
    if (weekendLike ? !isWeekend(x) : weekday(x) !== weekday(date)) continue;
    if (breadTotal(board, x) > 0) out.push(x);
  }
  return out;
}

/** 작년 같은 때 (위 설명) — 없으면 null */
export function specialLastYear(date: string): string | null {
  const m = mmdd(date);
  if (m === "02-29") return null;
  const sameDate = `${Number(date.slice(0, 4)) - 1}-${m}`;
  if (SPECIAL_FIXED.includes(m)) return sameDate;
  const name = holidayName(date);
  if (weekdayHoliday(date) && name) {
    const keys = name.split(";").map((s) => s.trim());
    for (let k = -40; k <= 40; k++) {
      const x = addDays(sameDate, k);
      if ((holidayName(x) || "").split(";").some((s) => keys.includes(s.trim()))) return x;
    }
    return sameDate;
  }
  // 기간 안 보통 날 — 364일 전(같은 요일), 그 날이 날짜가 정해진 날이면 같은 날짜 (쉬는 날 · 일하는 날이 같을 때만)
  for (const c of [addDays(date, -364), sameDate, addDays(date, -371), addDays(date, -357)]) {
    if (SPECIAL_FIXED.includes(mmdd(c))) continue;
    if (restLike(c) === restLike(date)) return c;
  }
  return null;
}

export interface SpecialFactor {
  /** 작년 같은 때 · 그날 빵 판매 */
  ly: string;
  lySold: number;
  /** 작년 견줄 날 · 평균 판매 */
  lyBase: string[];
  lyBaseAvg: number;
  /** 작년 배수 = 작년 그날 ÷ 작년 견줄 날 평균 */
  factor: number;
}
/** 작년 배수 — 작년 자료가 없으면 null (그때는 반반 규칙 그대로) */
export function specialFactor(board: Board, date: string): SpecialFactor | null {
  const ly = specialLastYear(date);
  if (!ly) return null;
  const lySold = breadTotal(board, ly);
  if (!(lySold > 0)) return null;
  const lyBase = specialBaseDays(board, ly, addDays(ly, -1));
  if (lyBase.length < SPECIAL_MIN_BASE) return null;
  const avg = lyBase.reduce((a, d) => a + breadTotal(board, d), 0) / lyBase.length;
  if (!(avg > 0)) return null;
  return { ly, lySold, lyBase, lyBaseAvg: Math.round(avg), factor: lySold / avg };
}

/** 올해 빵마다 견줄 날 수요 평균 (판 날만) — 최근 14일에 판 빵 · 그날 단종 빼고 · 이름은 계획 날 기준. 견줄 날에 판매가 없으면 base 0 */
export function specialBase(
  board: Board,
  date: string,
  asOf: string,
): { base: string[]; rows: { name: string; base: number; days: number }[] } {
  const base = specialBaseDays(board, date, asOf);
  const active = new Set<string>();
  for (const d of dayRange(addDays(asOf, -13), asOf))
    for (const [n, q] of breadSold(board, d, date))
      if (q > 0 && !NOT_BREAD.has(n) && !isDiscontinued(n, date)) active.add(n);
  const acc = new Map<string, number[]>();
  for (const d of base)
    for (const [n, v] of demandOn(board, d, date))
      if (active.has(n) && v.demand > 0) acc.set(n, [...(acc.get(n) || []), v.demand]);
  const rows = [...active]
    .sort((a, b) => a.localeCompare(b, "ko"))
    .map((name) => {
      const xs = acc.get(name) || [];
      return { name, base: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0, days: xs.length };
    });
  return { base, rows };
}

/** 보통 날(특별 기간 밖, SPECIAL_FROM 부터)의 반반 · 추세에서 건너뛸 날 — 특별 기간 날 (올해 · 작년 모두 월-일로) */
export function spanSkip(date: string, d: string): boolean {
  return date >= SPECIAL_FROM && !inSpecialSpan(date) && inSpecialSpan(d);
}

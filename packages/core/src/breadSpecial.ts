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
import { kidsPeopleHas, type Board } from "./metrics";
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

/* ---------- 방학 보정 (2026-12-21 사장님 '보정 넣기' — 12월 마지막 주 · 1월 1 ~ 2주는 방학) ----------
   작년 연말 평일 급증(12-29 ~ 31 · 1월 초 평일 2 ~ 3배)은 키즈 손님(겨울방학) 때문 — 올해 방학 흐름이 작년과 다르면 평일 배수가 어긋남.
   성탄 전 마지막 한 주 평일(12-17 ~ 12-23, 공휴일 빼고)의 손님 증가(음료 잔 수 ÷ 같은 요일 4번 평균 — 빵 매진 · 식사 메뉴 변화와 상관없는 값)를
   올해 · 작년 견줘, 특별 기간 평일(공휴일 · 이브 · 성탄 빼고 — 주말 · 성탄 · 1-1 은 방학과 상관이 적음) 배수에 곱함:
     보정 = 올해 증가 ÷ 작년 증가 (0.7 ~ 1.2 안으로) · 올해 그 주 실적이 아직 없으면(목요일 전 계획) 보정 없음 */
export const VACATION_ADJ_RANGE: Readonly<[number, number]> = [0.7, 1.2];
const RAMP_DAYS = 7;
/** 그 날이 속한 연말 · 연초 기간의 첫날 (12-24) */
export function seasonStart(date: string): string {
  const y = Number(date.slice(0, 4));
  return mmdd(date) >= SPECIAL_SPAN.from ? `${y}-${SPECIAL_SPAN.from}` : `${y - 1}-${SPECIAL_SPAN.from}`;
}
/** 성탄 전 마지막 한 주 평일 손님 증가 — 음료 잔 수 ÷ 같은 요일 4번 평균의 평균 (asOf 까지, 날이 없으면 null) */
export function rampLift(board: Board, start: string, asOf: string): { lift: number; days: string[] } | null {
  const days: string[] = [];
  const lifts: number[] = [];
  for (const d of dayRange(addDays(start, -RAMP_DAYS), addDays(start, -1))) {
    if (d > asOf || restLike(d) || !board.report(d)?.cafe) continue;
    const base = specialBaseDays(board, d, addDays(d, -1));
    const avg = base.length ? base.reduce((a, x) => a + board.day(x).cups, 0) / base.length : 0;
    const cups = board.day(d).cups;
    if (!(avg > 0) || !(cups > 0)) continue;
    days.push(d);
    lifts.push(cups / avg);
  }
  return days.length ? { lift: lifts.reduce((a, b) => a + b, 0) / lifts.length, days } : null;
}
export interface VacationAdj {
  /** 곱한 보정 (0.7 ~ 1.2) */
  k: number;
  /** 올해 · 작년 성탄 전 한 주 평일 손님 증가 · 쓴 날 */
  ty: number;
  ly: number;
  tyDays: string[];
}
/** 방학 보정을 받는 날 — 특별 기간 평일 (공휴일 · 이브 · 성탄 빼고) */
export const vacationDay = (d: string): boolean =>
  d >= SPECIAL_FROM && inSpecialSpan(d) && !restLike(d) && !["12-24", "12-25"].includes(mmdd(d));
/** 방학 보정 — 받는 날이 아니거나 올해 · 작년 성탄 전 한 주 실적이 없으면 null */
export function vacationAdj(board: Board, date: string, asOf: string): VacationAdj | null {
  if (!vacationDay(date)) return null;
  const start = seasonStart(date);
  const ty = rampLift(board, start, asOf);
  const lyStart = `${Number(start.slice(0, 4)) - 1}-${SPECIAL_SPAN.from}`;
  const ly = rampLift(board, lyStart, addDays(lyStart, -1));
  if (!ty || !ly || !(ly.lift > 0)) return null;
  const [lo, hi] = VACATION_ADJ_RANGE;
  return { k: Math.min(hi, Math.max(lo, ty.lift / ly.lift)), ty: ty.lift, ly: ly.lift, tyDays: ty.days };
}
/* ---------- 키즈 입장객으로 방학 따라가기 (2026-12-31 사장님 '1번으로 해') ----------
   "연말에 사람이 많이 몰리는 이유 … 그 기간이 방학 기간이야. 초등학생, 유치원, 어린이집" · "1월 10일 전후로 다시 빵량이 줄어 …
   유치원, 어린이집의 방학이 끝나면 키즈의 수요도 확 줄어 — 평일에는 30 ~ 60 수준, 지금은 평일도 100이 넘어" — 방학이 끝나는 때는 해마다 달라
   작년 날짜만 따르면 어긋남. 그래서 계획을 셀 때마다(목요일 주간안 · 날마다 3일 뒤 최종안) 올해 최근 방학 평일(이 철 · asOf 까지 · 가까운 것부터
   KIDS_GAUGE_DAYS 번)의 키즈 입장객이 평소(그 요일 특별 기간 앞 견줄 날 평균)보다 늘어난 수(넘침)를 작년 같은 때(specialLastYear)의 넘침과 견줌:
     - 작년 같은 때도 방학 중(넘침 하루 평균 KIDS_GAUGE_MIN 명 이상): g = 올해 넘침 ÷ 작년 넘침 (KIDS_GAUGE_RANGE 안)
         특별 기간 평일 배수 = 1 + (작년 배수 − 1) × g   — 늘어난 몫(방학 손님)만 올해 세기만큼, 평소 손님 몫은 그대로
     - 작년엔 그때 이미 방학이 끝났는데(넘침 < KIDS_GAUGE_MIN) 올해는 아직 넘침 → 올해 방학이 이어지는 중:
         배수 = max(작년 배수, 1 + 작년 철 키즈 1명당 빵 배수 × 올해 넘침)   (1명당 = 작년 철 방학 평일 (빵 배수 − 1) ÷ 키즈 넘침 의 가운데 값)
     - 둘 다 넘침이 없으면 작년 배수 그대로 (g = 1)
   - 올해 이 철 방학 평일 자료가 아직 없으면(12-24 주간안 등) 예전 방학 보정(성탄 전 한 주 음료 잔 수 — vacationAdj) 그대로
   - 주말 · 이브 · 성탄 · 공휴일은 키즈 보정 없음(작년 배수) — 방학과 상관이 적음
   - 방학이 끝나는 첫날은 그 뒤 계획부터 따라감(3일 뒤 최종안은 어제까지 마감 자료로 셈) */
export const KIDS_GAUGE_DAYS = 2;
export const KIDS_GAUGE_RANGE: Readonly<[number, number]> = [0.3, 2.5];
/** 넘침이 이만큼(명, 하루 평균) 넘으면 방학 중으로 봄 */
export const KIDS_GAUGE_MIN = 20;
/** 그날 키즈 입장객 수 (없으면 null) */
export type KidsOf = (d: string) => number | null;
/** 보고에 저장된 키즈 입장객 (metrics kidsPeople — 교환권 시절은 카페에서 쓴 교환권 장 수) */
export const kidsOn =
  (board: Board): KidsOf =>
  (d) =>
    kidsPeopleHas(board, d) ? board.day(d).kidsPeople : null;
export interface KidsGauge {
  /** g = 작년도 방학 중이라 넘침끼리 견줌 · persist = 작년엔 끝났는데 올해는 이어짐 · flat = 둘 다 넘침 없음 */
  mode: "g" | "persist" | "flat";
  g: number;
  /** 올해 쓴 날 · 작년 같은 때 */
  days: string[];
  lyDays: string[];
  /** 하루 평균 넘침 (명) */
  ty: number;
  ly: number;
  /** persist 일 때 작년 철 키즈 1명당 빵 배수 */
  slope?: number;
}
/** 그날 키즈 넘침 = 그날 키즈 − 견줄 날(같은 요일 · 특별 기간 앞) 평균 — 자료가 없으면 null */
export function kidsExcess(board: Board, d: string, kidsOf: KidsOf = kidsOn(board)): number | null {
  const k = kidsOf(d);
  if (k == null) return null;
  const xs = specialBaseDays(board, d, addDays(d, -1))
    .map(kidsOf)
    .filter((v): v is number => v != null);
  return xs.length ? k - xs.reduce((a, b) => a + b, 0) / xs.length : null;
}
/** 지난 철(작년 12-24 ~ 1-17) 방학 평일의 키즈 1명당 빵 배수 — 가운데 값 (없으면 null) */
export function kidsSlope(board: Board, date: string, kidsOf: KidsOf = kidsOn(board)): number | null {
  const start = seasonStart(date);
  const lyStart = `${Number(start.slice(0, 4)) - 1}-${SPECIAL_SPAN.from}`;
  const xs: number[] = [];
  for (let d = lyStart; inSpecialSpan(d); d = addDays(d, 1)) {
    if (restLike(d) || ["12-24", "12-25"].includes(mmdd(d))) continue;
    const e = kidsExcess(board, d, kidsOf);
    const base = specialBaseDays(board, d, addDays(d, -1));
    const avg = base.length ? base.reduce((a, x) => a + breadTotal(board, x), 0) / base.length : 0;
    const sold = breadTotal(board, d);
    if (e == null || e < KIDS_GAUGE_MIN || !(avg > 0) || !(sold > 0)) continue;
    xs.push((sold / avg - 1) / e);
  }
  if (!xs.length) return null;
  xs.sort((a, b) => a - b);
  const m = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[m] : (xs[m - 1] + xs[m]) / 2;
}
/** 키즈로 방학 따라가기 — 받는 날(특별 기간 평일)이 아니거나 올해 이 철 방학 평일 자료가 아직 없으면 null */
export function kidsGauge(board: Board, date: string, asOf: string, kidsOf: KidsOf = kidsOn(board)): KidsGauge | null {
  if (!vacationDay(date)) return null;
  const start = seasonStart(date);
  const days: string[] = [];
  const lyDays: string[] = [];
  let ty = 0;
  let ly = 0;
  for (let d = asOf; d >= start && days.length < KIDS_GAUGE_DAYS; d = addDays(d, -1)) {
    if (!vacationDay(d) || !board.report(d)?.cafe) continue;
    const l = specialLastYear(d);
    const te = kidsExcess(board, d, kidsOf);
    const le = l ? kidsExcess(board, l, kidsOf) : null;
    if (te == null || le == null || !l) continue;
    days.push(d);
    lyDays.push(l);
    ty += te;
    ly += le;
  }
  if (!days.length) return null;
  const n = days.length;
  const [lo, hi] = KIDS_GAUGE_RANGE;
  const base = { days, lyDays, ty: ty / n, ly: ly / n };
  if (ly / n >= KIDS_GAUGE_MIN) return { mode: "g", g: Math.min(hi, Math.max(lo, ty / ly)), ...base };
  if (ty / n >= KIDS_GAUGE_MIN) {
    const slope = kidsSlope(board, date, kidsOf);
    if (slope != null && slope > 0) return { mode: "persist", g: 1, slope, ...base };
  }
  return { mode: "flat", g: 1, ...base };
}
/** 계획에 쓰는 배수 — 특별 기간 평일은 키즈로 방학 따라가기(kidsGauge), 올해 자료가 아직 없으면 예전 방학 보정(vacationAdj) · 작년 자료가 없으면 null */
export function specialPlanFactor(
  board: Board,
  date: string,
  asOf: string,
  kidsOf?: KidsOf,
): (SpecialFactor & { raw: number; adj?: VacationAdj; kids?: KidsGauge }) | null {
  const f = specialFactor(board, date);
  if (!f) return null;
  const kids = kidsGauge(board, date, asOf, kidsOf);
  if (kids) {
    const factor = kids.mode === "persist" ? Math.max(f.factor, 1 + kids.slope! * kids.ty) : 1 + (f.factor - 1) * kids.g;
    return { ...f, raw: f.factor, factor, kids };
  }
  const adj = vacationAdj(board, date, asOf);
  return { ...f, raw: f.factor, factor: f.factor * (adj?.k ?? 1), ...(adj ? { adj } : {}) };
}

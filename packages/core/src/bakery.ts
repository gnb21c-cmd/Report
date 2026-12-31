/* ============================================================
   베이커리 작업지시 — 계획(plans) · 확정(orders) 문서와 그 규칙 (D 매니저 앱 · D-1 현장 태블릿 · 15시 예약 작업이 함께 씀)
   [주간] 매주 목요일 아침 6시: 다음 주 월 ~ 일 7일치 계획(주간 잠정안) → 매니저가 목요일 18시 전에 잠정 확정
          (새벽 00:47 ~ 05:17 에 미리 계산해 두고 매니저 앱에는 6시부터 보임 — 수요일 확정 실적은 아직 없어
           수요일 밤 마지막 마감 전 카페 숫자로 셈(live.ts withLiveCafe), 없으면 화요일까지)
   [최종] 매일 15시: 3일 뒤 수량을 다시 셈(아침 09:10 수집한 어제까지 실적의 오차 보정 · 잠정 확정 수량 ±10% 안) → 매니저가 그날 18시 전에 최종 확정
          (비 예보 주말 × 토 125% · 일 120% 는 2026-10-21 부터 홀드 — 아래 '비 예보 주말')
   [늘림] 10-26 계획부터 빵별 예측(작년 기반 추세) × 평일 1.5 · 휴일 1.3 — 실제 매진이 20:40 목표가 아니라 15:30 쯤이라 (2026-10-21 사장님, 아래 '생산 수량 올림')
          금 → 월 · 토 → 화 · 일 → 수 · 월 → 목 · 화 → 금 · 수 → 토 · 목 → 일 (목요일은 다음 주 주간 계획도 함께)
   마감이 지나도 확정이 없으면: 잠정 = 주간 계획 수량, 최종 = 최종 계산 수량을 그대로 '자동'
   [현장] 아침 6시부터 그날 — 오늘 생산(최종) + 내일 준비(최종, 하루 전에 미리 준비) 두 날을 함께 보여 줌
   생산 = 최종 수량, 폐기 = 생산 − 판매(정가 + 50% 할인). 그날 아침 6시(productionStarted) 뒤에도 매니저가 바꿀 수 있음 — 최종 당일 갑자기 줄일 수 있어서 (2026-11-01 사장님, 바꾼 수량이 그날 생산 기록 · dayChangeAt)
   보고 앱(B)은 마감일의 plans · orders 를 그날 생산 기록으로 읽어 영수증 판매와 맞춤 (dayResult · breadTotals)
   ============================================================ */
import { breadKey, breadLabel, breadNameOn, breadNewName, breadSold, isDiscontinued, renameLast, renameSum } from "./breadNames";
import { addDays, dayRange, weekday, WEEKDAY_KO } from "./dates";
import { BINARY_FROM, demandOn, halfway, tempUpOf, type HitReport, type MidTemp } from "./breadBinary";
import { NEW_BREAD_MANUAL_DAYS, TREND_FROM, trendDay, trendPastDays, trendTrust, type Trust } from "./breadTrend";
import { isSpecialDay, specialBase, specialPlanFactor, vacationDay, type KidsGauge, type SpecialFactor, type VacationAdj } from "./breadSpecial";
import { bandRange, breadPlan, dayKind, forecastVisitors, weeklyOutlook, withinBand, type DayKind, type Learned } from "./forecast";
import type { Board } from "./metrics";
import { NOT_BREAD } from "./rules";
import type { DayWeather, WeatherMap } from "./weather";

/** 최종안을 세는 시각 (한국 시간, 매일) — 예약 작업은 조금 일찍 걸어 둠 */
export const PLAN_TIME = "15:00";
/** 주간 잠정안이 매니저 앱에 열리는 시각 (목요일, 한국 시간) — 계산은 새벽에 미리 */
export const WEEK_PLAN_TIME = "06:00";
/** 주간 계획을 세는 요일 (목) */
export const WEEK_PLAN_WEEKDAY = 4;
/** 최종 확정 = 3일 뒤 */
export const FINAL_LEAD = 3;
/** 매니저 확정 마감 (한국 시간, 잠정 · 최종 모두) */
export const CONFIRM_DEADLINE = "18:00";
/** 최종 수량은 잠정 확정 수량의 ±10% 안 (재료 · 인원 계획이 흔들리지 않게) */
export const FINAL_BAND = 0.1;
/** 현장 태블릿의 하루 시작 */
export const DAY_START = "06:00";

/** 만드는 단위 (적지 않은 빵은 1개 단위) — 같은 요일 칸(±1)도 이 단위 */
export const PRODUCTION_UNIT: Readonly<Record<string, number>> = { 몽블랑: 5 };
export const breadUnit = (name: string) => PRODUCTION_UNIT[name] || 1;

/* ---------- 올림 단위 (2026-10-22 사장님) ----------
   시나몬롤은 10개 · 우유모닝빵은 2개(짝수) 단위로 '올림' — 10-29(목)에 발표하는 11-02 ~ 08 주간안부터 (주간안 · 최종안 · 매니저가 고친 수량)
   (처음엔 10-26 최종안부터였으나 사장님이 11-02 계획부터로 바꿈 — 2026-10-22)
   같은 요일 칸(±1)은 그대로 1개씩 쌓고, 마지막 수량만 올림 · 최종안 ±10% 범위를 넘어도 올림
   팥앙금샌드(옛 고소한옛날맘모스)는 4개 단위 올림 (2026-10-25 사장님 — 예측 6개면 8개) — 지금 나가 있는 명령서(10-26 부터)도:
   매니저가 계획 수량 그대로 확정했으면 올림, 매니저가 고친 수량이면 그대로 (roundUnitOrder · apps/collector/src/plan.ts PLAN_UNIT_FIX)
   빵 이름이 바뀌어도 같은 빵 (옛 이름 · 새 이름 모두 새 이름의 단위, breadNames.ts) */
export const ROUND_UP_UNIT: Readonly<Record<string, number>> = { 시나몬롤: 10, 우유모닝빵: 2, 팥앙금샌드: 4 };
export const ROUND_UP_FROM = "2026-11-02";
/** 빵마다 올림을 시작하는 날이 다르면 (없으면 ROUND_UP_FROM) */
export const ROUND_UP_FROM_OF: Readonly<Record<string, string>> = { 팥앙금샌드: "2026-10-26" };
/** 그날 올림 단위 (없으면 1) */
export const roundUpUnit = (name: string, date?: string): number => {
  const n = breadNewName(name);
  return date && date >= (ROUND_UP_FROM_OF[n] ?? ROUND_UP_FROM) ? ROUND_UP_UNIT[n] || 1 : 1;
};
/** 그날 그 빵을 만드는 단위 (화면 '○개 단위' 표시) */
export const planUnit = (name: string, date?: string): number => Math.max(breadUnit(name), roundUpUnit(name, date));

/* ---------- 정해 둔 수량 (2026-10-25 사장님) ----------
   팥앙금샌드(옛 고소한옛날맘모스)는 12 ~ 16개로 정함 — 평일(금요일 포함) 12개 · 휴일 16개, 이미 발표한 주의 10-29 ~ 11-01 최종안만
   11-02 주간안(10-29 목 발표)부터는 10-28 까지 판매로 다른 빵처럼 예측 (4개 단위 올림은 그대로 — 2026-10-25 사장님)
   예측 · 같은 요일 칸(±1) · 최종안 ±10% 를 쓰지 않음 · 평일 합계 300 ~ 320 맞춤 때도 그대로 (다른 빵으로 맞춤)
   최종안 때 매니저가 잠정 확정에서 고친 수량(주간안과 다름)이면 그대로 */
export interface FixedQty {
  /** 쓰기 시작하는 계획 날 */
  from: string;
  /** 마지막 계획 날 */
  to: string;
  weekday: number;
  holiday: number;
}
export const FIXED_QTY: Readonly<Record<string, FixedQty>> = { 팥앙금샌드: { from: "2026-10-29", to: "2026-11-01", weekday: 12, holiday: 16 } };
/** 그날 정해 둔 수량 (없으면 null) — 옛 이름도 새 이름으로 찾음 */
export function fixedQtyOf(name: string, date: string): number | null {
  const f = FIXED_QTY[breadNewName(name)];
  return f && date >= f.from && date <= f.to ? (dayKind(date) === "휴일" ? f.holiday : f.weekday) : null;
}

/** 단위에 맞추기 — 가까운 배수 (0 보다 많으면 적어도 한 단위), 범위가 있으면 범위 안의 배수 중 가까운 것
 *  date 를 주면 그날 올림 단위(시나몬롤 10 · 우유모닝빵 2)는 올림 (범위와 상관없이) */
export function snapUnit(name: string, qty: number, lo?: number, hi?: number, date?: string): number {
  const up = roundUpUnit(name, date);
  if (up > 1) return qty > 0 ? Math.max(up, Math.ceil(qty / up - 1e-6) * up) : 0;
  const u = breadUnit(name);
  const q = Math.max(0, Math.round(qty));
  if (u === 1 || q === 0) return q;
  let best = Math.max(u, Math.round(q / u) * u);
  if (lo != null && hi != null && (best < lo || best > hi)) {
    const inside: number[] = [];
    for (let m = Math.ceil(lo / u) * u; m <= hi; m += u) if (m > 0) inside.push(m);
    if (inside.length) best = inside.reduce((a, b) => (Math.abs(b - q) < Math.abs(a - q) ? b : a));
  }
  return best;
}

export interface PlanItem {
  name: string;
  qty: number;
  /** 보정 전 예측 수량 (다음 보정의 기준 — 보정이 되풀이해 쌓이지 않게) */
  base?: number;
  /** 같은 요일 결과로 더한 칸 (±1 씩 쌓임, 예측의 ±30% 안 · 0 이면 없음) — 다음 같은 요일이 이어 받음 */
  step?: number;
  /** 예전 보정 배수 (2026-10 까지 쓰던 2주 보정 — 지금은 안 씀, 예전 문서에만) */
  adj?: number;
  /** 최종 계산에서: 잠정 수량 ±10% 범위 */
  lo?: number;
  hi?: number;
  /** 새 빵(판매 4주가 안 됨) — 예측하지 않고 매니저가 기입 (계획 수량 0, 11-09 계획부터 · breadTrend.ts) */
  manual?: boolean;
  /** 키친용 모닝빵 — 판매용 아님 (시그니처 플래터용, withKitchen) */
  kitchen?: boolean;
  /** 지난 4주 할인 + 폐기가 많아 추세에서 줄인 빵 (11-09 계획부터 · SLOW_CUT) */
  slow?: boolean;
  /** 새 빵 — 지난 4주 같은 요일 판매 평균으로 채운 수량 (매니저가 고칠 수 있음, 11-09 계획부터) */
  est?: boolean;
  /** 두 가지 계획 (planCompare.ts, 2026-11-05 사장님) — 가 추세 계획 · 나 조정 계획 수량 (qty 는 그 주에 쓰는 쪽) */
  trend?: number;
  tuned?: number;
  /** 반반 규칙 (11-16 계획부터, breadBinary.ts) — 지난 같은 요일 판매(정가 + 할인 × 0.5). 그 요일에 안 판 빵은 없음 → 추세 그대로 */
  last?: number;
  /** 반반 결과 (기온 조정 · 만드는 단위 전) — 기온 조정은 늘 이것에서 새로 (withTemp) */
  bin?: number;
}

/** 기온 미세 조정 (11-16 계획부터) — 그날 예보 최고 · 최저 · 중기예보 발표 · 배수(더움 · 추움이면 1.1, 아니면 null) · 예보가 아직 없으면 pending */
export interface TempNote {
  max: number | null;
  min: number | null;
  tmFc?: string;
  up: number | null;
  why?: "더움" | "추움";
  pending?: boolean;
}

/** 한 번 센 계획 (주간 또는 최종) */
export interface PlanStep {
  /** 센 날 (한국 날짜) */
  madeOn: string;
  /** 쓴 실적의 마지막 날 */
  asOf: string;
  kind: DayKind;
  /** 예상 손님 (명) */
  visitors: number;
  /** 날씨 칸 (모르면 '모름') */
  weather: string;
  items: PlanItem[];
  total: number;
  /** 최종안: 비 예보 주말이라 예정 수량에 곱한 배수 (토 1.25 · 일 1.2, rainUpOf) — 없으면 보통 최종안 */
  rainUp?: number;
  /** 빵별 예측에 곱한 생산 배수 (1.5, breadBoostOf) — 없으면 1 */
  boost?: number;
  /** 하루 합계를 맞춘 범위 (평일 300 ~ 320, breadBandOf) — 없으면 맞추지 않음 */
  band?: [number, number];
  /** 하루 목표 (11-09 계획부터 — 월 270 ~ 금 320 · 토 800 · 일 750, 새 빵 어림 포함 · 더하기 빵 제외) · 추세 그대로였다면 */
  target?: number;
  trendTotal?: number;
  /** 평일 · 휴일 따로 이번 주에 쓴 계획 (조정 · 추세)과 그 까닭 (지난 7일 두 계획 견주기 — planCompare.ts) */
  mode?: PlanModeNote;
  /** 예측 신뢰도 (11-09 계획부터 — 지난 4주가 고른지 · 최종안 때 그날 예보 기온 급변) · 매니저가 보고 조정 */
  trust?: Trust;
  /** 반반 규칙으로 센 주간안 (11-16 계획부터) — 지난 같은 요일 (발표 때 이미 끝난 가장 최근 같은 요일 · 없으면 null) */
  binary?: { lastDay: string | null };
  /** 기온 미세 조정 (11-16 계획부터, 주간안만) */
  temp?: TempNote;
  /** 특별한 날 (2026-12-24 부터 — 연말 · 연초 · 평일 공휴일, breadSpecial.ts): 작년 같은 때 배수 × 올해 견줄 날 수요
      at = 발표를 다시 한 때 (그 전에 한 잠정 확정은 예전 계획 기준) · prevTotal = 다시 하기 전 발표 합계 */
  special?: SpecialNote;
  /** 계산 규칙 판 (BREAD_RULES_VER — 2026-12-24 서버 우선: 서버(그룹웨어)와 GitHub 이 같은 규칙으로 셌는지 견줌) · 예전 계획엔 없음 */
  rules?: string;
}

/** 빵 계산 규칙 판 — **빵 규칙(bakery · breadTrend · breadBinary · breadSpecial · breadNames …)을 바꿀 때마다 새 날짜로 올림**.
    주간안 · 최종안 · 특별한 날 계획에 rules 로 찍혀, 서버(그룹웨어 @av/report)가 같은 판인지 견줌 — 다르면 서버는 대신 세지 않고 알림 (그룹웨어 docs/SERVER_FIRST.md 단계 4) */
export const BREAD_RULES_VER = "2026-12-31";
/** 3일 뒤 최종안에서 키즈 흐름으로 다시 센 배수가 주간안 배수와 이만큼 넘게 다르면 빵 수량을 그 비율로 (2026-12-31 — 작은 흔들림으로 매니저 수량을 건드리지 않게) */
export const FINAL_KIDS_MIN_CHANGE = 0.05;
const stamp = (st: PlanStep): PlanStep => (st.rules === BREAD_RULES_VER ? st : { ...st, rules: BREAD_RULES_VER });

export interface SpecialNote extends SpecialFactor {
  /** 올해 견줄 날 (그 수요 평균 × 배수) */
  base: string[];
  /** 방학 보정 전 작년 배수 · 방학 보정 (특별 기간 평일만 — breadSpecial.ts vacationAdj, 2026-12-21) — factor = raw × adj.k */
  raw?: number;
  adj?: VacationAdj;
  /** 키즈로 방학 따라가기 (특별 기간 평일 — breadSpecial.ts kidsGauge, 2026-12-31) — factor = 1 + (raw − 1) × kids.g (persist 면 max(raw, 1 + slope × ty)) */
  kids?: KidsGauge;
  /** 3일 뒤 최종안 때 다시 본 키즈 흐름 — 주간안 배수와 FINAL_KIDS_MIN_CHANGE 넘게 다르면 빵마다 scale 배 (2026-12-31) */
  final?: KidsGauge & { factor: number; scale: number; applied: boolean };
  at?: string;
  prevTotal?: number;
}

export interface Outlook {
  week: number;
  from: string;
  to: string;
  weekday: number | null;
  holiday: number | null;
}

export interface PlanDoc {
  v: 2;
  date: string;
  /** 주간 잠정안 (그 주 앞 목요일 아침 6시) */
  week?: PlanStep;
  /** 최종안 (3일 전 15시) */
  final?: PlanStep;
  /** 주간 계획의 월요일 문서에만: 그 주부터 1 ~ 4주차 평일 · 휴일 하루 생산 개수 */
  outlook?: Outlook[];
  /** 주간 계획의 월요일 문서에만 (11-16 계획부터): 발표하던 목요일에 견준 지난 7일(목 ~ 수) 발표 적중률 (breadBinary.ts hitReport) */
  hit?: HitReport;
}

export interface OrderLine {
  qty: number;
  by: string;
  at: string;
}
export interface OrderDoc {
  v: 2;
  date: string;
  /** 목요일 잠정 확정 */
  provisional: Record<string, OrderLine>;
  /** 3일 전 최종 확정 */
  final: Record<string, OrderLine>;
  /** 생산 실패 — 생산 중 상품성이 떨어지게 구워져 판매 전에 버린 수량 (생산한 날 매니저가 적음, 2026-11-04 사장님)
      판매를 시작한 수량 = 생산(최종) − 실패 · 보고 앱 '생산실패' · 현장 명령서 '생산실패' */
  fail?: Record<string, OrderLine>;
  /** 추가 생산 — 작업지시보다 더 구운 수량 (생산한 날 매니저가 적음, 2026-12-13 사장님)
      그날 최종 생산 = 작업지시(확정 · 자동) + 추가 → 마감 자료(판매)와 견줌 (남음 · 폐기 = 최종 생산 − 생산실패 − 판매) */
  extra?: Record<string, OrderLine>;
}

/* ---------- 생산한 날 기입 — 폐기(생산실패) · 추가 (2026-12-13 사장님) ----------
   칸 하나에 [− 폐기 / + 추가]를 골라 수량을 적음 — 저장은 따로(fail · extra), 한 빵에 둘 다 있어도 섞이지 않음
   제빵 매니저가 그날 15 ~ 17시에 적은 수량이 그날 최종 생산 → 마감 자료(판매)와 견줌 (기입은 예전처럼 그날 아침 6시 뒤 ~ 다음 날) */
export const DAY_FINAL_TIME: readonly [string, string] = ["15:00", "17:00"];
/** 추가 생산 기입을 시작한 날 — 이날부터 '기입한 최종 생산보다 더 팔림'을 보여 줌 (그 전 날은 추가 생산을 적는 곳이 없었음) */
export const EXTRA_FROM = "2026-12-14";

/** 베이커리 생산품이 아닌 상품(NOT_BREAD — 딸기잼 · 블루베리잼)과 그날 단종된 빵(isDiscontinued)을 뺀 계획 단계 (합계도 다시) — 이미 만든 계획을 읽을 때 */
function breadOnly(st: PlanStep | undefined, date: string): PlanStep | undefined {
  const out = (n: string) => NOT_BREAD.has(n) || isDiscontinued(n, date);
  // 이름이 바뀐 빵은 그날 이름으로 (저당팥빵 → 단팥빵 11-12 부터 — 이미 발표한 계획도, 2026-11-12 사장님 · breadNames.ts)
  const ren = (n: string) => breadNameOn(n, date);
  if (!st || !st.items?.some((i) => out(i.name) || ren(i.name) !== i.name)) return st;
  const have = new Set(st.items.map((i) => i.name));
  // 이미 새 이름 줄이 있으면 그 줄이 이김 (두 줄이 되지 않게)
  const items = st.items.filter((i) => !out(i.name) && (ren(i.name) === i.name || !have.has(ren(i.name)))).map((i) => (ren(i.name) === i.name ? i : { ...i, name: ren(i.name) }));
  return { ...st, items, total: items.reduce((a, b) => a + b.qty, 0) };
}
const breadLines = (m: Record<string, OrderLine> | undefined, date: string) => {
  const e = Object.entries(m || {}).filter(([n]) => !NOT_BREAD.has(n) && !isDiscontinued(n, date));
  const have = new Set(e.map(([n]) => n));
  const ren = (n: string) => breadNameOn(n, date);
  return Object.fromEntries(e.filter(([n]) => ren(n) === n || !have.has(ren(n))).map(([n, l]) => [ren(n), l]));
};

/** 클라우드 문서 → 계획 (예전 모양 v1 은 버림). 생산품이 아닌 상품 · 그날 단종된 빵은 여기서 뺌 — 매니저 앱 · 현장 태블릿 · 보고 앱 · 계획 작업이 모두 이렇게 읽음 */
export function asPlan(x: unknown): PlanDoc | null {
  const o = x as PlanDoc | null;
  if (!(o && o.v === 2 && typeof o.date === "string")) return null;
  const week = breadOnly(o.week, o.date);
  const final = breadOnly(o.final, o.date);
  return week === o.week && final === o.final ? o : { ...o, ...(week ? { week } : {}), ...(final ? { final } : {}) };
}
export function asOrder(x: unknown): OrderDoc | null {
  const o = x as OrderDoc | null;
  return o && o.v === 2 && typeof o.date === "string" ? { ...o, provisional: breadLines(o.provisional, o.date), final: breadLines(o.final, o.date), ...(o.fail ? { fail: breadLines(o.fail, o.date) } : {}), ...(o.extra ? { extra: breadLines(o.extra, o.date) } : {}) } : null;
}
export const emptyOrder = (date: string): OrderDoc => ({ v: 2, date, provisional: {}, final: {} });

/* ---------- 날짜 ---------- */

/** 그 날이 든 주의 주간 계획을 세는 목요일 (그 주 월요일의 나흘 전) */
export function weekPlanDay(date: string): string {
  const monday = addDays(date, -((weekday(date) + 6) % 7));
  return addDays(monday, -4);
}
/** 목요일 → 다음 주 월 ~ 일 */
export function weekDates(thursday: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(thursday, 4 + i));
}
/** 주간 잠정안을 매니저에게 보여 줄지 — 계산한 목요일 아침 6시부터 (새벽에 미리 계산돼 있어도 6시 전에는 숨김) */
export function weekPlanOpen(plan: PlanDoc | null | undefined, now: { date: string; time: string }): boolean {
  const made = plan?.week?.madeOn;
  if (!made) return false;
  return now.date > made || (now.date === made && now.time >= WEEK_PLAN_TIME);
}
/** 매니저 앱이 보는 계획 — 6시 전이면 새벽에 미리 계산한 주간 잠정안 · 1~4주 전망을 숨김 (최종안은 그대로) */
export function visiblePlan(plan: PlanDoc | null, now: { date: string; time: string }): PlanDoc | null {
  if (!plan?.week || weekPlanOpen(plan, now)) return plan;
  const { week: _w, outlook: _o, ...rest } = plan;
  return rest;
}
/** 최종 확정하는 날 (3일 전) */
export const finalDay = (date: string) => addDays(date, -FINAL_LEAD);

type Now = { date: string; time: string };
const passed = (now: Now, day: string) => now.date > day || (now.date === day && now.time >= CONFIRM_DEADLINE);

/** 발표된 마지막 날 (2026-12-21 사장님 "매주 목요일에 다음 주 1주치가 보여야 함") — 이번 주 목요일 아침 6시(주간안이 보이는 때)부터는 다음 주 일요일,
    그 전에는 이번 주 일요일 (지난 목요일에 발표한 주). 매니저 앱 날짜별 화면 · 현장 명령서가 여기까지 넘겨 봄 */
export function announcedUntil(now: Now): string {
  const mon = addDays(now.date, -((weekday(now.date) + 6) % 7));
  const thu = addDays(mon, 3);
  const open = now.date > thu || (now.date === thu && now.time >= WEEK_PLAN_TIME);
  return addDays(mon, open ? 13 : 6);
}

/** 현장 태블릿이 보여 줄 두 날 — 아침 6시 전에는 아직 어제 */
export function displayDays(now: Now): [string, string] {
  const today = now.time < DAY_START ? addDays(now.date, -1) : now.date;
  return [today, addDays(today, 1)];
}

/* ---------- 생산 수량 올림 (2026-10-21 사장님) ----------
   이번 주 실제 매진이 20:40 목표가 아니라 15:30 쯤 — 작년보다 추워 손님이 많거나 인지도가 오른 것으로 봄
   → 빵별 · 요일 추세는 작년 기반 계산(breadPlan) 그대로, 수량만 평일 · 금요일 × 1.5 · 휴일(토 · 일 · 공휴일) × 1.3
     (사장님 판단: 평일 300개 조금 넘게 · 휴일 900개 가까이 — 10-26 주 미리 셈 평일 196 → 302 · 토 691 → 898 · 일 652 → 848)
   10-22(목)에 세는 다음 주 10-26 계획부터. 같은 요일 칸(±1)은 올린 수량 위에 그대로 · 1 ~ 4주 전망도 같은 배수 · 비 예보 주말 배수는 홀드 */
export const BREAD_BOOST: Readonly<Record<DayKind, number>> = { 평일: 1.5, 금요일: 1.5, 휴일: 1.3 };
export const BREAD_BOOST_FROM = "2026-10-26";
/** 그날 계획의 생산 배수 (10-26 전은 1) */
export const breadBoostOf = (date: string): number => (date >= BREAD_BOOST_FROM ? BREAD_BOOST[dayKind(date)] : 1);

/* ---------- 제빵 품목 순서 (2026-10-22 사장님 표) ----------
   매니저 앱(잠정 · 최종 확정 · 7일 표 그림 · 명령서 · 결과) · 현장 태블릿이 이 순서로 보여 줌 (보고 앱 B 는 그대로)
   POS 상품 이름으로 (사장님 표의 줄임 이름은 옆에) · 띄어쓰기는 상관없음 · 표에 없는 빵은 맨 뒤 가나다 */
/* ---------- 키친용 모닝빵 (2026-11-04 사장님) — 판매용 아님 ----------
   시그니처 플래터(키친 · POS '시그니처 플래터')에 모닝빵 2피스가 같이 나감 · 우유모닝빵 1개 = 6피스 → 1개로 플래터 3개
   평일(금요일 포함) 2개 = 플래터 6개 · 휴일 5개 = 플래터 15개 (10-06 ~ 11-03 실제: 평일 평균 3.6개 · 최대 8 / 휴일 평균 11.7 · 최대 19)
   - 계획 문서에는 없고 계획이 있는 날 작업지시 · 매니저 결정 화면 맨 위에 붙음 (withKitchen · orderRows) — 매니저가 고치면 그 수량
   - 보고 자료의 생산 · 판매 · 폐기 · 평일 300 ~ 320 · 같은 요일 추세에는 넣지 않음 (dayResult · 명령서 합계에서 뺌)
   - 플래터가 더 팔리면 판매 중인 우유모닝빵을 3등분해 씀 → 우유모닝빵 폐기 = 생산 − 판매 − 플래터에 쓴 것(platter) */
export const KITCHEN_BREAD = "키친용 모닝빵";
export const KITCHEN_FROM = "2026-11-05";
export const KITCHEN_QTY: Readonly<Record<DayKind, number>> = { 평일: 2, 휴일: 5 } as Record<DayKind, number>;
/** 플래터 상품 이름 · 플래터에 쓰는 판매 빵 · 그 빵 1개로 플래터 몇 개 (6피스 ÷ 2피스) */
export const PLATTER_NAME = /시그니[처쳐]\s*플래터/;
export const PLATTER_BREAD = "우유모닝빵";
export const PLATTER_PER_BREAD = 3;
export const isKitchenBread = (name: string): boolean => breadKey(name || "") === breadKey(KITCHEN_BREAD);
/** 그날 키친용 모닝빵 기본 수량 (11-05 전 날은 null) */
export function kitchenQty(date: string): number | null {
  if (date < KITCHEN_FROM) return null;
  return dayKind(date) === "휴일" ? KITCHEN_QTY.휴일 : KITCHEN_QTY.평일;
}
/** 계획 줄에 키친용 모닝빵을 붙임 (이미 있으면 · 11-05 전 날이면 그대로) — 매니저 결정 화면 · 7일 표 그림
    qty = 매니저가 잠정 확정 때 고친 수량 (최종 확정 화면의 최종안 — 다른 빵처럼 잠정 확정 수량을 이어 감) */
export function withKitchen<T extends { name: string; qty: number }>(items: T[], date: string, qty?: number | null): (T | PlanItem)[] {
  const q = kitchenQty(date);
  if (q == null || items.some((i) => isKitchenBread(i.name))) return items;
  return [...items, { name: KITCHEN_BREAD, qty: qty ?? q, base: q, kitchen: true }];
}
/** 그날 시그니처 플래터 판매 개수 */
export function platterSold(board: Board, date: string): number {
  return board.products(date, date, "키친").reduce((a, p) => a + (PLATTER_NAME.test(p.name) ? Math.max(0, p.qty) : 0), 0);
}

export const BREAD_ORDER: readonly string[] = [
  "우유모닝빵",
  "팥앙금샌드", // 옛 고소한옛날맘모스 (2026-10-25 이름 바꿈 — 옛 이름도 이 자리, breadNames.ts)
  "갈릭소시지빵", // 표: 갈릭소세지빵
  "시나몬롤",
  "메가모카번", // 표: 메가번
  // 초코바게트 — 11-05 까지 만들고 단종 (2026-11-05 사장님: 목록에서 지움 · breadNames.ts DISCONTINUED)
  // 피칸무화과베이글 — 11-30 까지 만들고 12-01(화)부터 단종 (2026-12-01 사장님: 목록에서 지움 · breadNames.ts DISCONTINUED)
  "먹물트리플치즈",
  "구수한만능감자빵",
  "흑미로만든수수부꾸미", // 표: 수수부꾸미
  "단팥빵", // 옛 인절미팥빵 → 저당팥빵(2026-10-25 이름 바꿈) → 단팥빵(11-12 부터, 2026-11-12)
  "감자파니니",
  "쫀득크림빵",
  "소금빵",
  "소보로팥소금빵",
  "명란소금빵", // 2026-10-24 새 빵 — 소보로팥소금빵 다음 (2026-10-25 사장님)
  // 초코파삭 — 11-15 까지 팔리고 단종 (2026-11-26 사장님: 목록에서 지움 · breadNames.ts DISCONTINUED 11-26 까지)
  "갈릭바게트볼", // 표: 갈릭볼
  "아망드보스톡", // 표: 아몬드보스톡
  "아스타나버터떡", // 표: 버터떡 1개
  "몽블랑",
  "찢어먹는생식빵", // 표: 식빵
  "옥수수찰빵(3EA)", // 표: 옥수수찰빵
  "스파이시 파누쪼", // 표: 스파이시파노쪼
  "스위트 파누쪼", // 표: 스위트파노쪼
  // 감계무량샌드위치 — 11-08 까지 만들고 단종 (2026-11-05 사장님: 목록에서 지움 · breadNames.ts DISCONTINUED)
  "에그타르트",
  "고메스콘",
  "초코스콘",
  "레몬파운드", // 표: 레몬쌀파운드
  "무화과파운드", // 표: 무화과쌀파운드
  "애플시나몬쌀파운드", // 표: 사과파운드
  "티라미두유볼(소)",
  "후르츠생크림케이크", // 표: 복숭아생크림케이크 — 계절 과일에 따라 이름만 바뀜, '…생크림케이크'는 모두 이 자리 (2026-10-22 사장님)
];
// 이름이 바뀐 빵은 가장 새 이름으로도 같은 자리 (표에 저당팥빵으로 적혀 있어도 단팥빵이 그 자리 — 2026-11-12)
const ORDER_INDEX = new Map(BREAD_ORDER.map((n, i) => [breadKey(breadNewName(n)), i]));
const CAKE_AT = BREAD_ORDER.length - 1;
/** 표에서 몇 번째 (없으면 맨 뒤) — 이름에 '생크림케이크'가 들어가면 과일이 바뀌어도 생크림케이크 자리 · 이름이 바뀐 빵은 옛 이름도 같은 자리 */
export function breadOrderAt(name: string): number {
  if (isKitchenBread(name)) return -1; // 키친용 모닝빵 — 우유모닝빵보다 위 가장 처음 (2026-11-04 사장님)
  const k = breadKey(breadNewName(name));
  return ORDER_INDEX.get(k) ?? (k.includes("생크림케이크") ? CAKE_AT : BREAD_ORDER.length);
}
/** 표 순서대로 (표에 없는 빵은 맨 뒤 가나다) — 원래 목록은 그대로 두고 새 목록 */
export function sortBread<T>(xs: readonly T[], nameOf: (x: T) => string = (x) => (x as { name: string }).name): T[] {
  const at = (x: T) => breadOrderAt(nameOf(x));
  return [...xs].sort((a, b) => at(a) - at(b) || nameOf(a).localeCompare(nameOf(b), "ko"));
}

/* ---------- 평일 하루 합계 범위 (2026-10-21 사장님) ----------
   월 ~ 목 평일은 하루 300 ~ 320개 안 — 같은 요일 칸(±1) · 날씨 · 예상 손님 추세로 날마다 달라지되 그 범위 안에서
   넘으면 320, 모자라면 300 으로 빵마다 같은 비율로 줄이거나 늘림 (빵 사이 비율 · 몽블랑 5개 단위는 그대로). 10-26 계획부터 · 금요일 · 휴일은 없음
   [11-09 계획부터 없앰 — 2026-11-05 사장님] 이 범위는 생산 늘림(× 1.5 · 120% 이야기) 때 정한 것 — 평일은 270 ~ 280 쯤이 맞았으니
   같은 요일 추세(TREND_FROM)부터는 원래대로 추세 그대로 (실제 자료 미리 셈: 월 ~ 목 새 빵 포함 약 250 ~ 275개) */
export const WEEKDAY_BREAD_BAND: Readonly<[number, number]> = [300, 320];
/** 그날 하루 합계 범위 (없으면 null) — 10-26 ~ 11-08 계획의 월 ~ 목만 */
export function breadBandOf(date: string): [number, number] | null {
  if (date >= TREND_FROM) return null;
  return date >= BREAD_BOOST_FROM && dayKind(date) === "평일" ? [WEEKDAY_BREAD_BAND[0], WEEKDAY_BREAD_BAND[1]] : null;
}

/** 하루 합계를 lo ~ hi 안으로 — 넘으면 hi, 모자라면 lo 로 빵마다 같은 비율 (반올림 차이는 1개 단위 빵 중 많은 것부터 한 개씩) · 안이면 그대로
 *  새 빵은 범위 밖에 따로 (그 수량 그대로 · 나머지 빵만 lo ~ hi, 2026-10-25 사장님)
 *  — 11-08 계획까지는 명란소금빵(NEW_BREAD) · 11-09 계획부터는 매니저 기입 빵(manual, breadTrend.ts) */
export function fitTotal<T extends { name: string; qty: number; manual?: boolean }>(items: T[], lo: number, hi: number, date?: string): T[] {
  const outside = (i: T) => !!i.manual || bandOutside(i.name, date);
  if (items.some(outside)) {
    const fitted = new Map(fitTotal(items.filter((i) => !outside(i)), lo, hi, date).map((i) => [i.name, i]));
    return items.map((i) => fitted.get(i.name) ?? i);
  }
  // 올림 단위 빵(시나몬롤 10 · 우유모닝빵 2 · 팥앙금샌드 4) · 정해 둔 수량(팥앙금샌드 12 · 16)은 그 수량 그대로 두고 범위는 다른 빵으로 맞춤 (2026-10-25)
  //   — 같이 늘리면 이미 올린 수량을 또 올려 부풀어서 (예측 11 → 올림 20 → 늘림 21 → 또 올림 30)
  const keep = (name: string) => roundUpUnit(name, date) > 1 || (date != null && fixedQtyOf(name, date) != null);
  const fixed = items.filter((i) => keep(i.name));
  if (fixed.length && fixed.length < items.length) {
    const f = fixed.reduce((a, b) => a + b.qty, 0);
    const rest = new Map(fitTotal(items.filter((i) => !keep(i.name)), lo - f, hi - f, date).map((i) => [i.name, i]));
    return items.map((i) => rest.get(i.name) ?? i);
  }
  const total = items.reduce((a, b) => a + b.qty, 0);
  if (!items.length || total <= 0 || (total >= lo && total <= hi)) return items;
  const target = total > hi ? hi : lo;
  const out = items.map((it) => ({ ...it, qty: snapUnit(it.name, (it.qty * target) / total, undefined, undefined, date) }));
  let diff = target - out.reduce((a, b) => a + b.qty, 0);
  const ones = out.filter((i) => planUnit(i.name, date) === 1 && i.qty > 0).sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name, "ko"));
  for (let k = 0; diff !== 0 && ones.length && k < 100000; k++) {
    const it = ones[k % ones.length];
    if (diff > 0) {
      it.qty++;
      diff--;
    } else if (it.qty > 1) {
      it.qty--;
      diff++;
    }
  }
  return out;
}

/* ---------- 새 빵 (2026-10-25 사장님) — 명란소금빵 ----------
   10-24 부터 POS 에서 팔기 시작(생산 계획 없이 만들어 거의 매일 매진) → 10-29(목) 발표 11-02 ~ 주간안부터 계획에 넣음 (그 전 날짜 계획에는 안 넣음)
   - 처음 4주(첫 판매부터 28일 실적이 쌓일 때까지) 하루 수량 = 그날 소보로팥소금빵 수량의 80% (반올림 · 적어도 1개)
     (사장님 말씀 '단팥소금빵' — POS 에는 소보로팥소금빵 · 처음엔 같은 수량이었으나 인기가 없을 수 있어 약간 보수적으로, 2026-10-25)
     주간안은 주간안의, 최종안(3일 전)은 최종안의 소보로팥소금빵으로 · 매니저가 잠정 확정 때 명란을 고쳤으면 그 수량 그대로
     같은 요일 ±1 칸 · 매진 더하기는 쓰지 않음 (처음엔 소금빵 1/3 · 매진이면 평일 +3 · 휴일 +6 이었으나 같은 날 사장님이 바꿈)
   - 28일 실적이 쌓이면 다른 빵처럼 판매 추이로 (breadPlan)
   - 평일 하루 합계 300 ~ 320 범위 밖에 따로 (그 수량 그대로 더함 — fitTotal)
   11-09 계획(11-05 목 발표 주간안)부터는 같은 요일 추세(breadTrend.ts · TREND_FROM) — 판매 4주가 안 된 빵은 모두 매니저 기입(manual)이라 이 규칙은 11-08 까지 계획에만
   (2026-10-27 사장님이 새 빵 매니저 기입으로 바꿈 · 10-29 매니저가 11-02 주를 이미 확정해 그 주는 이 규칙 그대로 — 사장님) */
export interface NewBreadRule {
  /** 계획에 넣는 첫 날 */
  from: string;
  /** 처음 4주 동안 수량을 따라가는 빵 */
  same: string;
  /** 따라가는 빵 수량에 곱하는 비율 (반올림 · 적어도 1개) */
  ratio: number;
  /** 첫 판매부터 이만큼(일) 실적이 쌓이면 판매 추이로 */
  learnDays: number;
}
export const NEW_BREAD: Readonly<Record<string, NewBreadRule>> = {
  명란소금빵: { from: "2026-11-02", same: "소보로팥소금빵", ratio: 0.8, learnDays: 28 },
};
/** 평일 합계 범위 밖에 따로 두는 빵 (같은 요일 추세 날짜에서는 매니저 기입 빵만 — fitTotal) */
const bandOutside = (name: string, date?: string) => name in NEW_BREAD && (date == null || date < TREND_FROM);

/** 그 빵이 처음 팔린 날 (asOf 까지 · 없으면 null) */
export function firstSold(board: Board, name: string, asOf: string): string | null {
  if (!board.first) return null;
  for (const d of dayRange(board.first, asOf)) if ((breadSold(board, d, "9999-12-31").get(breadNewName(name)) || 0) > 0) return d;
  return null;
}

/** 처음 4주 규칙을 쓰는지 — 첫 판매부터 asOf 까지 learnDays 일이 안 됐으면 (아직 안 팔렸어도) */
export function newBreadEarly(board: Board, name: string, asOf: string): boolean {
  const rule = NEW_BREAD[name];
  if (!rule) return false;
  const f = firstSold(board, name, asOf);
  return !f || dayRange(f, asOf).length < rule.learnDays;
}

/** 그날 목록에서 따라가는 빵 수량 × 비율 (옛 이름도 · 반올림, 따라가는 빵이 있으면 적어도 1개 · 없으면 0) */
const sameQty = (items: readonly PlanItem[], rule: NewBreadRule) => {
  const q = items.find((i) => breadNewName(i.name) === rule.same)?.qty ?? 0;
  return q > 0 ? Math.max(1, Math.round(q * rule.ratio)) : 0;
};

/** 그날 계획에 새 빵 넣기 — 넣는 날 전이면 빼고, 처음 4주면 따라가는 빵 수량 × 비율(범위 밖), 그 뒤면 판매 추이 그대로 */
function withNewBread(board: Board, items: PlanItem[], asOf: string, date: string): PlanItem[] {
  let out = items;
  for (const [name, rule] of Object.entries(NEW_BREAD)) {
    if (date < rule.from) {
      out = out.filter((i) => i.name !== name);
      continue;
    }
    if (!newBreadEarly(board, name, asOf)) continue;
    const qty = sameQty(out, rule);
    out = out.filter((i) => i.name !== name);
    if (qty > 0) out = [...out, { name, qty, base: qty }];
  }
  return out;
}

/* ---------- 계획 세기 ---------- */

/** 같은 요일 칸 — 이름이 바뀐 빵은 새 이름으로 이어 받음 (옛 이름 칸 → 새 이름 계획) */
const stepsByNew = (steps: Record<string, number>) => {
  const out: Record<string, number> = {};
  for (const [n, k] of Object.entries(steps)) out[breadNewName(n)] = (out[breadNewName(n)] || 0) + k;
  return out;
};

/** 11-09 계획(11-05 목 발표)부터 — 같은 요일 추세(breadTrend.ts) → 만드는 단위 → 평일 300 ~ 320 (새 빵은 0 개 · 매니저 기입, 범위 밖)
 *  생산 늘림 · 같은 요일 칸 · 날씨 배수 없음. 예상 손님 · 날씨 칸은 보여 주기만 */
/** 이번 주에 쓴 계획 (조정 · 추세) — 평일 · 휴일 따로, 빵별 조정은 빵마다 (지난 견주기 결과 · planCompare.ts verdictOf) */
export interface PlanModeNote {
  평일: "조정" | "추세";
  휴일: "조정" | "추세";
  /** 빵별 조정을 이번 주에 뺀 빵 (그 빵은 추세가 더 맞았음) */
  drop?: string[];
  /** 판정 까닭 — 어긋남 합 (가 추세 · 나 조정) · 견준 날 수 */
  why?: string;
}
export const DEFAULT_MODE: PlanModeNote = { 평일: "조정", 휴일: "조정" };

/* ---------- 하루 목표 (2026-11-05 사장님) — 11-09 계획부터 ----------
   11월이 빨리 추워짐 → 평일은 월 270 → 금 320 으로 차례로 · 토 800 · 일 750 (일요일이 토요일보다 조금 덜 팔림, 평일에 낀 공휴일은 일요일처럼)
   하루 합계(새 빵 어림 포함)를 목표에 맞추되 빵마다 추세를 감안:
   - 지난 28일 할인 + 폐기가 생산의 25% 이상이던 빵(slowBreads) = 추세 × 0.9 (약간 줄임)
   - 나머지 빵은 추세 비율 그대로 늘리거나 줄여 목표를 채움 (만드는 단위는 그대로 — 올림 빵은 올림 · 몽블랑 5 가까운 수)
   - 새 빵(판매 28일 안 됨) = 판 날의 같은 요일 판매 평균 × 작년 추세선 비율 (newBreadEstimate · 매니저가 고칠 수 있음) — 판 날이 없으면 0 · 매니저 기입
   - 빵별 조정 — 목표에 맞춘 뒤 더하거나 빼거나 정한 수량으로 (결과를 보고 다시 정함):
     수수부꾸미 · 옥수수찰빵 +2 (인기가 올라가 시험) · 소금빵 −4 · 에그타르트 평일 10 · 주말(휴일) 35 (2026-11-05 사장님)
   - 아직 안 팔린 포스 빵(클래식롤케이크) = 0 · 매니저 기입 (목록 맨 뒤 — 순서는 BREAD_ORDER 그대로) */
export const DAY_TARGET: Readonly<Record<number, number>> = { 1: 270, 2: 283, 3: 295, 4: 308, 5: 320, 6: 800, 0: 750 };
export const SLOW_SHARE = 0.25;
export const SLOW_CUT = 0.9;
export const SLOW_DAYS = 28;
export const BREAD_PLUS: Readonly<Record<string, number>> = { 흑미로만든수수부꾸미: 2, "옥수수찰빵(3EA)": 2, 소금빵: -4 };
/** 빵별 정한 수량 — 평일(금요일 포함) · 휴일 (목표에 맞춘 뒤 이 수량으로) */
export const BREAD_SET: Readonly<Record<string, { 평일: number; 휴일: number }>> = { 에그타르트: { 평일: 10, 휴일: 35 } };
/** 포스에 올라 있지만 아직 판매 기록이 없는 빵 — 계획에 0 개 · 매니저 기입으로 (2026-11-05 사장님 포스 화면) */
export const POS_NEW_BREADS: readonly string[] = ["클래식롤케이크"];
/** 그날 하루 목표 (11-09 ~ 11-15 계획만 — 그 전 · 11-16 반반 규칙부터는 null) */
export function dayTarget(date: string): number | null {
  // 11-16 계획부터는 반반 규칙 — 하루 목표 없음 (2026-11-10 사장님 '가')
  if (date < TREND_FROM || date >= BINARY_FROM) return null;
  const w = weekday(date);
  return w >= 1 && w <= 5 && dayKind(date) === "휴일" ? DAY_TARGET[0] : DAY_TARGET[w];
}
/** 할인 · 폐기가 많은 빵 (새 이름) — 지난 28일 작업지시가 있던 날의 (할인판매 + 폐기) ÷ 내놓은 수량(생산 − 생산실패)이 25% 이상
    (2026-11-05 사장님: 생산실패는 판매 전에 이미 버린 것 — 생산 10 · 실패 1 · 정가 5 · 할인 2 면 내놓은 9개에 수요 7 · 폐기 2) · docs = 날짜 → 그날 계획 · 확정 */
export function slowBreads(board: Board, asOf: string, docs: (date: string) => { plan: PlanDoc | null; order: OrderDoc | null } | undefined): Set<string> {
  const acc = new Map<string, { made: number; bad: number }>();
  for (const d of dayRange(addDays(asOf, -(SLOW_DAYS - 1)), asOf)) {
    const x = docs(d);
    if (!x?.plan || !board.report(d)?.cafe) continue;
    for (const r of dayResult(board, d, x.plan, x.order)) {
      if (!r.made) continue;
      const k = breadNewName(r.name);
      const a = acc.get(k) || { made: 0, bad: 0 };
      a.made += Math.max(0, r.made - (r.fail || 0));
      a.bad += r.half + (r.waste || 0);
      acc.set(k, a);
    }
  }
  return new Set([...acc].filter(([, a]) => a.made > 0 && a.bad / a.made >= SLOW_SHARE).map(([k]) => k));
}
/** 새 빵 어림 — 판매 실적이 있던 날로 요일 추세를 작년 베이커리 판매 추세선에 견줌 (2026-11-05 사장님)
    = 지난 4주 같은 요일 중 판 날의 판매 평균 × 그날 비율(다른 빵과 같은 작년 추세선 비율, trendDay.ratio)
    같은 요일에 판 날이 아직 없으면 지난 28일 같은 평일 · 휴일 중 판 날의 평균 × 비율 · 판 날이 없으면 0 (매니저 기입) */
function newBreadEstimate(board: Board, date: string, asOf: string, name: string, ratio: number): number {
  const avg = (days: string[]) => {
    const xs = days.map((p) => breadSold(board, p, date).get(name) || 0).filter((q) => q > 0);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  };
  const hol = dayKind(date) === "휴일";
  const same = avg(trendPastDays(board, date, asOf));
  const kind = same ?? avg(dayRange(addDays(asOf, -(SLOW_DAYS - 1)), asOf).filter((d) => (dayKind(d) === "휴일") === hol));
  return kind == null ? 0 : Math.round(kind * ratio);
}

/** 특별한 날 계획 (2026-12-21 사장님 — breadSpecial.ts): 빵마다 올해 견줄 날 수요 평균 × 작년 배수 → 올림 → 만드는 단위
    견줄 날에 판매가 없는 빵은 매니저 기입(0) · 아직 안 팔린 포스 빵도 매니저 기입 · 기온 × 110% 는 겹쳐 곱하지 않음. 특별한 날이 아니거나 작년 자료가 없으면 null */
export function specialStep(board: Board, weather: WeatherMap, learned: Learned, madeOn: string, asOf: string, date: string, at?: string): PlanStep | null {
  if (!isSpecialDay(date)) return null;
  const f = specialPlanFactor(board, date, asOf);
  if (!f) return null;
  const s = specialBase(board, date, asOf);
  if (s.base.length < 2) return null;
  const items: PlanItem[] = s.rows.map((r) =>
    r.base > 0 ? { name: r.name, qty: snapUnit(r.name, Math.ceil(r.base * f.factor - 1e-9), undefined, undefined, date), base: Math.round(r.base * f.factor) } : { name: r.name, qty: 0, manual: true },
  );
  const have = new Set(items.map((i) => breadKey(breadNewName(i.name))));
  for (const n of POS_NEW_BREADS) if (!have.has(breadKey(n))) items.push({ name: n, qty: 0, manual: true });
  const v = forecastVisitors(board, weather, asOf, date, learned);
  return {
    madeOn,
    asOf,
    kind: v.kind,
    visitors: v.value,
    weather: v.weather.cls,
    items,
    total: items.reduce((a, b) => a + b.qty, 0),
    special: { ...f, base: s.base, ...(at ? { at } : {}) },
    rules: BREAD_RULES_VER,
  };
}

/** 반반 규칙 주간안 (11-16 계획부터, 2026-11-10 사장님 — breadBinary.ts)
    빵마다 발표 = 반올림((지난 같은 요일 판매 + 추세) ÷ 2) → 만드는 단위. 하루 목표 · 빵별 더하기 · 정한 수량 · 할인 많은 빵 줄이기 · 두 계획 없음
    새 빵 어림 · 매니저 기입 · 아직 안 팔린 포스 빵 · 단종은 예전 그대로 */
function binaryStep(board: Board, weather: WeatherMap, learned: Learned, madeOn: string, asOf: string, date: string, temps?: Readonly<Record<string, MidTemp>>): PlanStep {
  // 특별한 날(연말 · 연초 · 평일 공휴일)은 같은 요일 반반 대신 작년 같은 때 배수 (2026-12-21 사장님, breadSpecial.ts) — 작년 자료가 없으면 반반 그대로
  const sp = specialStep(board, weather, learned, madeOn, asOf, date);
  if (sp) return sp;
  const v = forecastVisitors(board, weather, asOf, date, learned);
  const t = trendDay(board, asOf, madeOn, date);
  const lastDay = t.past[0] ?? null;
  const last = lastDay ? demandOn(board, lastDay, date) : new Map<string, { demand: number }>();
  const items: PlanItem[] = t.items
    .map((i) => {
      const trend = Math.round(i.raw);
      const l = last.get(i.name)?.demand ?? 0;
      const bin = l > 0 ? halfway(l, trend) : trend;
      return { name: i.name, qty: snapUnit(i.name, bin, undefined, undefined, date), base: trend, trend, bin, ...(l > 0 ? { last: l } : {}) };
    })
    .filter((i) => i.bin > 0);
  // 새 빵 — 처음 판 날부터 2주가 안 됐으면 매니저 기입, 2주가 쌓인 뒤 발표부터 판 날 실적으로 어림 (2026-11-14 사장님)
  for (const n of t.newBreads) {
    const days = (Date.parse(asOf) - Date.parse(t.firstSold[n] ?? asOf)) / 864e5 + 1;
    const q = days >= NEW_BREAD_MANUAL_DAYS ? newBreadEstimate(board, date, asOf, n, t.ratio) : 0;
    items.push(q > 0 ? { name: n, qty: q, base: q, est: true } : { name: n, qty: 0, manual: true });
  }
  const have = new Set(items.map((i) => breadKey(breadNewName(i.name))));
  for (const n of POS_NEW_BREADS) if (!have.has(breadKey(n))) items.push({ name: n, qty: 0, manual: true });
  const st: PlanStep = { madeOn, asOf, kind: v.kind, visitors: v.value, weather: v.weather.cls, items, total: items.reduce((a, b) => a + b.qty, 0), binary: { lastDay }, trust: trendTrust(t) };
  return withTemp(st, date, temps?.[date]);
}

/** 기온 미세 조정 (2026-11-10 사장님) — 그날 예보 최고 기온이 28도 이상 · 15도 이하면 반반 빵마다 반반 결과 × 110% → 반올림 → 만드는 단위
    새 빵 어림 · 매니저 기입은 그대로 · 예보가 없으면 반반 그대로 '기다림'(목요일 낮에 다시) · 늘 반반 결과(bin)에서 새로 셈 (되풀이해도 쌓이지 않음) */
export function withTemp(st: PlanStep, date: string, t: MidTemp | null | undefined): PlanStep {
  const hit = t ? tempUpOf(t.max) : null;
  const up = hit?.up ?? 1;
  const items = st.items.map((i) => (i.bin == null ? i : { ...i, qty: snapUnit(i.name, Math.round(i.bin * up + 1e-9), undefined, undefined, date) }));
  const temp: TempNote = t ? { max: t.max, min: t.min, tmFc: t.tmFc, up: hit?.up ?? null, ...(hit ? { why: hit.why } : {}) } : { max: null, min: null, up: null, pending: true };
  return { ...st, items, total: items.reduce((a, b) => a + b.qty, 0), temp };
}

function trendStep(board: Board, weather: WeatherMap, learned: Learned, madeOn: string, asOf: string, date: string, slow: ReadonlySet<string> = new Set(), mode: PlanModeNote = DEFAULT_MODE, temps?: Readonly<Record<string, MidTemp>>): PlanStep {
  if (date >= BINARY_FROM) return binaryStep(board, weather, learned, madeOn, asOf, date, temps);
  const v = forecastVisitors(board, weather, asOf, date, learned);
  const t = trendDay(board, asOf, madeOn, date);
  const target = dayTarget(date);
  // 새 빵 — 같은 요일 판매 평균 (없으면 매니저 기입)
  const est = new Map(t.newBreads.map((n) => [n, newBreadEstimate(board, date, asOf, n, t.ratio)]));
  const estSum = [...est.values()].reduce((a, b) => a + b, 0);
  const isSlow = (n: string) => slow.has(breadNewName(n));
  // 할인 · 폐기 많은 빵은 추세 × 0.9, 나머지는 같은 배수로 목표를 채움
  const want = (i: { name: string; raw: number }) => (isSlow(i.name) ? i.raw * SLOW_CUT : i.raw);
  const slowSum = t.items.filter((i) => isSlow(i.name)).reduce((a, i) => a + want(i), 0);
  const restSum = t.items.filter((i) => !isSlow(i.name)).reduce((a, i) => a + i.raw, 0);
  const f = target != null && restSum > 0 ? Math.max(0, (target - estSum - slowSum) / restSum) : 1;
  const items: PlanItem[] = t.items
    .map((i) => ({ name: i.name, qty: snapUnit(i.name, isSlow(i.name) ? want(i) : i.raw * f, undefined, undefined, date), base: Math.round(i.raw), ...(isSlow(i.name) ? { slow: true } : {}) }))
    .filter((i) => i.qty > 0);
  // 반올림 차이는 늘리는 빵(1개 단위) 중 많은 것부터 한 개씩 — 목표에 딱 맞게
  if (target != null) {
    let diff = target - estSum - items.reduce((a, b) => a + b.qty, 0);
    const ones = items.filter((i) => !i.slow && planUnit(i.name, date) === 1).sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name, "ko"));
    for (let k = 0; diff !== 0 && ones.length && k < 100000; k++) {
      const it = ones[k % ones.length];
      if (diff > 0) {
        it.qty++;
        diff--;
      } else if (it.qty > 1) {
        it.qty--;
        diff++;
      } else if (ones.every((o) => o.qty <= 1)) break;
    }
  }
  // 새 빵 + 빵별 조정(수수부꾸미 · 옥수수찰빵 +2 · 소금빵 −4 · 에그타르트 평일 10 · 휴일 35) · 아직 안 팔린 포스 빵
  const plus = (n: string) => BREAD_PLUS[breadNewName(n)] ?? 0;
  for (const n of t.newBreads) {
    const q = est.get(n) || 0;
    items.push(q > 0 ? { name: n, qty: Math.max(0, q + plus(n)), base: q, est: true } : { name: n, qty: 0, manual: true });
  }
  const hol = dayKind(date) === "휴일";
  for (const it of items) {
    if (it.est || it.manual) continue;
    const set = BREAD_SET[breadNewName(it.name)];
    if (set) it.qty = hol ? set.휴일 : set.평일;
    else if (plus(it.name)) it.qty = Math.max(0, it.qty + plus(it.name));
  }
  const have = new Set(items.map((i) => breadKey(breadNewName(i.name))));
  for (const n of POS_NEW_BREADS) if (!have.has(breadKey(n))) items.push({ name: n, qty: 0, manual: true });
  const trendTotal = Math.round(t.items.reduce((a, i) => a + i.raw, 0) + estSum);
  // 두 가지 계획을 모두 남기고(가 추세 · 나 조정) 이번 주에 쓸 쪽을 qty 로 — 평일 · 휴일 따로, 빵별 조정은 빵마다 (2026-11-05 사장님)
  if (target != null) {
    const rawOf = new Map(t.items.map((i) => [i.name, i.raw]));
    const use = hol ? mode.휴일 : mode.평일;
    const drop = new Set((mode.drop || []).map((n) => breadNewName(n)));
    for (const it of items) {
      const trend = it.manual ? 0 : it.est ? it.base ?? 0 : snapUnit(it.name, rawOf.get(it.name) ?? it.qty, undefined, undefined, date);
      it.tuned = it.qty;
      it.trend = trend;
      if (use === "추세" || drop.has(breadNewName(it.name))) it.qty = trend;
    }
  }
  return { madeOn, asOf, kind: v.kind, visitors: v.value, weather: v.weather.cls, items, total: items.reduce((a, b) => a + b.qty, 0), ...(target != null ? { target, trendTotal, mode } : {}), trust: trendTrust(t) };
}

function step(board: Board, weather: WeatherMap, learned: Learned, madeOn: string, asOf: string, date: string, steps: Record<string, number>, slow?: ReadonlySet<string>, mode?: PlanModeNote, temps?: Readonly<Record<string, MidTemp>>): PlanStep {
  if (date >= TREND_FROM) return trendStep(board, weather, learned, madeOn, asOf, date, slow, mode, temps);
  const p = breadPlan(board, weather, asOf, date, learned);
  const boost = breadBoostOf(date);
  const band = breadBandOf(date);
  const st = stepsByNew(steps);
  const raw: PlanItem[] = p.items.map((it) => {
    const base = Math.round(it.qty * boost);
    // 정해 둔 수량(팥앙금샌드 12 · 16) — 예측 · 같은 요일 칸 없이
    const fx = fixedQtyOf(it.name, date);
    if (fx != null) return { name: it.name, qty: fx, base };
    const k = clampStep(it.name, base, st[breadNewName(it.name)] ?? 0);
    return { name: it.name, qty: snapUnit(it.name, base + k * breadUnit(it.name), undefined, undefined, date), base, ...(k ? { step: k } : {}) };
  });
  const fitted = band ? fitTotal(raw, band[0], band[1], date) : raw;
  // 새 빵(명란소금빵) — 다른 빵을 범위에 맞춘 뒤 그날 소보로팥소금빵의 80% (범위 밖)
  const items = withNewBread(board, fitted, asOf, date);
  return { madeOn, asOf, kind: p.visitors.kind, visitors: p.visitors.value, weather: p.visitors.weather.cls, items, total: items.reduce((a, b) => a + b.qty, 0), ...(boost !== 1 ? { boost } : {}), ...(band ? { band } : {}) };
}

/** 1 ~ 4주 전망 × 생산 배수 (평일 칸 × 평일 배수 · 휴일 칸 × 휴일 배수, 그 주가 10-26 부터일 때) */
function boostOutlook(o: Outlook[]): Outlook[] {
  const x = (v: number | null, kind: DayKind, from: string) => (v == null ? null : from >= BREAD_BOOST_FROM ? Math.round(v * BREAD_BOOST[kind]) : v);
  return o.map((w) => ({ ...w, weekday: x(w.weekday, "평일", w.from), holiday: x(w.holiday, "휴일", w.from) }));
}

/** 1 ~ 4주 전망 (11-09 계획부터) — 같은 요일 추세로 그 주 평일 · 휴일 하루 평균 빵 개수 (월 ~ 목은 평일 300 ~ 320 범위 안으로 · 새 빵 · 단위 전) */
export function trendOutlook(board: Board, asOf: string, today: string, start: string): Outlook[] {
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  return [0, 1, 2, 3].map((w) => {
    const from = addDays(start, 7 * w);
    const days = dayRange(from, addDays(from, 6));
    // 하루 목표(11-09 계획부터) + 더하기 빵 — 목표가 없는 날은 추세 그대로
    const plusSum = Object.values(BREAD_PLUS).reduce((a, b) => a + b, 0);
    const tot = (d: string) => {
      // 특별한 날(연말 · 연초 · 평일 공휴일)은 작년 같은 때 배수 × 올해 견줄 날 수요 — 전망도 계획과 같게 (2026-12-21 '놓친 곳 확인')
      const sf = isSpecialDay(d) ? specialPlanFactor(board, d, asOf) : null;
      if (sf) {
        const sb = specialBase(board, d, asOf);
        if (sb.base.length >= 2) return sb.rows.reduce((a, r) => a + r.base, 0) * sf.factor;
      }
      const target = dayTarget(d);
      if (target != null) return target + plusSum;
      const t = trendDay(board, asOf, today, d).items.reduce((a, i) => a + i.raw, 0);
      const band = breadBandOf(d);
      return band ? Math.min(band[1], Math.max(band[0], t)) : t;
    };
    return { week: w + 1, from, to: addDays(from, 6), weekday: avg(days.filter((d) => dayKind(d) !== "휴일").map(tot)), holiday: avg(days.filter((d) => dayKind(d) === "휴일").map(tot)) };
  });
}

/** 목요일 아침 — 다음 주 월 ~ 일 주간 잠정안 (있던 최종안은 그대로 두도록 week 만 돌려줌). steps = 날짜 → 빵별 같은 요일 칸 (11-09 계획부터는 안 씀) */
export function makeWeek(board: Board, weather: WeatherMap, learned: Learned, thursday: string, asOf: string, steps: Record<string, Record<string, number>> = {}, slow?: ReadonlySet<string>, mode?: PlanModeNote, temps?: Readonly<Record<string, MidTemp>>): { date: string; week: PlanStep; outlook?: Outlook[] }[] {
  const dates = weekDates(thursday);
  return dates.map((date, i) => ({
    date,
    week: stamp(step(board, weather, learned, thursday, asOf, date, steps[date] || {}, slow, mode, temps)),
    ...(i === 0 ? { outlook: date >= TREND_FROM ? trendOutlook(board, asOf, thursday, date) : boostOutlook(weeklyOutlook(board, asOf, date, learned)) } : {}),
  }));
}

/* ---------- 비 예보 주말 (2026-10-18 사장님) ----------
   3일 전 15시 최종안 때 기상청 단기예보로 그날이 비(영업 시간 06 ~ 21시 중 비 · 강우)면 손님이 늘므로
   예정 수량(매니저 잠정 확정, 없으면 주간 수량)을 토요일 125% · 일요일 120% 로 올림 — ±10% 범위 없이, 몽블랑은 5개 단위
   평일 · 맑음 · 구름 · 눈 · 관측(지난 날)은 그대로 보통 최종안 · 10-26 계획부터 (RAIN_WEEKEND_FROM)
   [홀드 2026-10-21 사장님] 생산 늘림(평일 × 1.5 · 휴일 × 1.3)으로 모수가 커져, 비가 많이 오면 도리어 손님이 줄 수 있음
     → 쓰지 않음 (규칙은 남겨 둠). 늘림 결과를 보고 다음 주에 다시 정함 — 다시 쓰려면 RAIN_WEEKEND_HOLD = false */
export const RAIN_WEEKEND_HOLD = true;
export const RAIN_WEEKEND_UP: Readonly<Record<number, number>> = { 6: 1.25, 0: 1.2 };
/** 비 예보 주말을 쓰는 첫 계획 날 (2026-10-18 사장님 — 10-24 · 10-25 는 예전 그대로) */
export const RAIN_WEEKEND_FROM = "2026-10-26";

/** 그날 비 예보 주말 배수 (아니면 null · 홀드 중이면 늘 null) */
export function rainUpOf(date: string, w: DayWeather | undefined, hold = RAIN_WEEKEND_HOLD): number | null {
  if (hold) return null;
  const up = RAIN_WEEKEND_UP[weekday(date)];
  if (!up || date < RAIN_WEEKEND_FROM || !w || w.source !== "forecast") return null;
  return w.key === "rain" || w.key === "heavyrain" ? up : null;
}

/**
 * 매일 15시 — 3일 뒤 최종안. 주간 잠정안이 없으면 null (작업지시를 쓰기 전 날)
 * 빵마다 기준 = 매니저 잠정 확정 수량(없으면 주간 수량) → 새로 센 수량을 그 ±10% 안으로 묶음
 * 새로 생긴 빵(잠정에 없던 빵)은 새로 센 수량 그대로
 */
export function makeFinal(board: Board, weather: WeatherMap, learned: Learned, today: string, asOf: string, plan: PlanDoc | null, order: OrderDoc | null, steps: Record<string, number> = {}): PlanStep | null {
  const f = finalOf(board, weather, learned, today, asOf, plan, order, steps);
  return f && stamp(f);
}
function finalOf(board: Board, weather: WeatherMap, learned: Learned, today: string, asOf: string, plan: PlanDoc | null, order: OrderDoc | null, steps: Record<string, number>): PlanStep | null {
  const date = addDays(today, FINAL_LEAD);
  if (!plan?.week || plan.date !== date) return null;
  // 11-09 계획부터 — 다시 세지 않음 (2026-10-27 사장님)
  if (date >= TREND_FROM) return holdFinal(board, weather, learned, today, asOf, date, plan.week, order);
  const now = step(board, weather, learned, today, asOf, date, steps);
  const up = rainUpOf(date, weather[date]);
  const fresh = new Map(now.items.map((i) => [i.name, i]));
  const anchor = new Map<string, number>();
  for (const it of plan.week.items) anchor.set(it.name, it.qty);
  // 키친용 모닝빵은 계획 줄이 아님 (판매용 아님 — 평일 300 ~ 320 에 넣지 않게, orderRows 가 따로 붙임)
  for (const [n, l] of Object.entries(order?.provisional || {})) if (!isKitchenBread(n)) anchor.set(n, l.qty);
  const names = [...new Set([...anchor.keys(), ...fresh.keys()])];
  const weekQty = new Map(plan.week.items.map((i) => [i.name, i.qty]));
  /** 매니저가 잠정 확정 때 주간안과 다른 수량으로 고쳤으면 그 수량 */
  const edited = (name: string): number | null => {
    const q = order?.provisional?.[name]?.qty;
    return q != null && q !== weekQty.get(name) ? q : null;
  };
  // 새 빵 처음 4주 — 최종안의 따라가는 빵(소보로팥소금빵) × 비율 (아래에서 범위 맞춘 뒤), 매니저가 고쳤으면 그 수량
  const early = new Set(names.filter((n) => NEW_BREAD[n] && newBreadEarly(board, n, asOf)));
  const items: PlanItem[] = names
    .map((name) => {
      const f = fresh.get(name);
      const a = anchor.get(name);
      if (early.has(name)) return { name, qty: edited(name) ?? a ?? f?.qty ?? 0, base: f?.base ?? a ?? 0 };
      // 정해 둔 수량(팥앙금샌드 12 · 16) — 이미 나간 주간안 수량이 달라도 그 수량, 매니저가 고쳤으면 그 수량
      const fx = fixedQtyOf(name, date);
      if (fx != null) return { name, qty: edited(name) ?? fx, base: f?.base ?? a ?? fx };
      // 비 예보 주말 — 예정 수량 × 배수 (잠정에 없던 빵은 새로 센 수량 × 배수), 같은 요일 칸은 이어 감
      if (up) {
        const b = a ?? f!.qty;
        return { name, qty: snapUnit(name, Math.round(b * up), undefined, undefined, date), base: f?.base ?? b, ...(f?.step ? { step: f.step } : {}) };
      }
      if (a == null) return f!;
      const [lo, hi] = bandRange(a, FINAL_BAND);
      const qty = snapUnit(name, withinBand(a, f?.qty ?? 0, FINAL_BAND), lo, hi, date);
      return { name, qty, base: f?.base ?? a, ...(f?.step ? { step: f.step } : {}), lo, hi };
    })
    .filter((i) => i.qty > 0)
    .sort((x, y) => y.qty - x.qty || x.name.localeCompare(y.name, "ko"));
  // 평일 하루 합계 범위 — 잠정 ±10% 로 묶은 뒤에도 300 ~ 320 안으로 (새 빵은 범위 밖)
  const banded = now.band ? fitTotal(items, now.band[0], now.band[1], date) : items;
  // 새 빵 처음 4주 — 범위 맞춘 최종안의 따라가는 빵 수량 × 비율 (매니저가 고친 수량 · 따라가는 빵이 없는 날은 그대로)
  const fitted = banded.map((i) => {
    if (!early.has(i.name) || edited(i.name) != null) return i;
    const q = sameQty(banded, NEW_BREAD[i.name]);
    return q > 0 ? { ...i, qty: q, base: q } : i;
  });
  return { ...now, items: fitted, total: fitted.reduce((a, b) => a + b.qty, 0), ...(up ? { rainUp: up } : {}) };
}

/**
 * 11-09 계획부터의 최종안 (3일 전 15시) — 다시 세지 않음 (2026-10-27 사장님)
 * 빵마다 매니저 잠정 확정 수량(없으면 주간안) 그대로 · ±10% · 비 예보 · 범위 다시 맞춤 없음
 * 새 빵(매니저 기입)은 잠정 확정에 기입한 수량, 안 했으면 0 (최종 확정 때 기입)
 * 그날 기상청 예보가 나와 있으니 지난 4주 같은 요일보다 급격히 추워지거나 더워지면 신뢰도를 낮춰 보여 줌 → 매니저가 보고 조정
 */
function holdFinal(board: Board, weather: WeatherMap, learned: Learned, today: string, asOf: string, date: string, week: PlanStep, order: OrderDoc | null): PlanStep {
  const v = forecastVisitors(board, weather, asOf, date, learned);
  const prov = order?.provisional || {};
  // 특별한 날 (2026-12-21 사장님) — 주간안이 예전 규칙(같은 요일 반반)으로 나갔으면 특별한 날 계획을 지금 세고,
  // 발표를 다시 하기 전(special.at 전)에 한 잠정 확정도 예전 계획 기준이라 빵마다 큰 쪽. 특별한 날 주간안에 맞춰 한 잠정 확정은 그대로
  const sp = isSpecialDay(date) ? (week.special ? week : specialStep(board, weather, learned, today, asOf, date)) : null;
  if (sp) {
    const at = week.special ? week.special.at : undefined;
    const fresh = (l: OrderLine | undefined) => !!l && !!week.special && (!at || (l.at || "") >= at);
    // 키즈로 방학 따라가기 (2026-12-31 사장님 '1번') — 주간안 뒤 올해 방학 흐름(키즈 넘침)이 바뀌었으면 배수 비율만큼 빵마다 (매니저 잠정 확정 수량도 같은 비율 · 매니저 기입 새 빵은 그대로)
    let scale = 1;
    let final: SpecialNote["final"];
    if (week.special && vacationDay(date)) {
      const nf = specialPlanFactor(board, date, asOf);
      if (nf?.kids && week.special.factor > 0) {
        const r = nf.factor / week.special.factor;
        const applied = Math.abs(r - 1) >= FINAL_KIDS_MIN_CHANGE;
        if (applied) scale = r;
        final = { ...nf.kids, factor: nf.factor, scale: r, applied };
      }
    }
    const items: PlanItem[] = sp.items
      .map((it) => {
        const l = prov[it.name];
        const held = l ? (fresh(l) ? l.qty : Math.max(l.qty, it.qty)) : it.qty;
        const qty = scale !== 1 && held > 0 ? snapUnit(it.name, Math.ceil(held * scale - 1e-9), undefined, undefined, date) : held;
        return { name: it.name, qty, ...(it.base != null ? { base: it.base } : {}), ...(it.manual && !l ? { manual: true } : {}) };
      })
      .filter((i) => i.qty > 0 || i.manual);
    const special = sp.special && final ? { ...sp.special, final } : sp.special;
    return { madeOn: today, asOf, kind: v.kind, visitors: v.value, weather: v.weather.cls, items, total: items.reduce((a, b) => a + b.qty, 0), special };
  }
  const items: PlanItem[] = week.items
    .map((it) => ({ name: it.name, qty: prov[it.name]?.qty ?? it.qty, ...(it.base != null ? { base: it.base } : {}), ...(it.manual ? { manual: true } : {}) }))
    .filter((i) => i.qty > 0 || i.manual);
  const trust = trendTrust(trendDay(board, asOf, week.madeOn, date), weather);
  return { madeOn: today, asOf, kind: v.kind, visitors: v.value, weather: v.weather.cls, items, total: items.reduce((a, b) => a + b.qty, 0), trust };
}

/* ---------- 현장 태블릿 복사본 ---------- */

/** 태블릿 주소 뒤 키 번호 — 숫자 4 ~ 12자리 (매니저 앱에서 정하고 바꿈, 바꾸면 예전 주소는 막힘) */
export const validFloorKey = (k: string) => /^[0-9]{4,12}$/.test(k);

/**
 * 현장 태블릿(D-1)에 주는 복사본 — 빵 이름 · 수량 · 정한 날만 (예상 손님 · 날씨 · 보정 · 누가 확정했는지는 뺌)
 * 태블릿 주소에는 매장 열쇠 대신 태블릿 열쇠를 써서, 직원이 매출 보고(B)를 열 수 없게 함
 */
export function floorCopy(plan: PlanDoc | null | undefined, order: OrderDoc | null | undefined): { plan: PlanDoc | null; order: OrderDoc | null } {
  const lite = (st?: PlanStep): PlanStep | undefined =>
    st && { madeOn: st.madeOn, asOf: st.asOf, kind: st.kind, visitors: 0, weather: "", total: st.total, items: st.items.map((i) => ({ name: i.name, qty: i.qty })) };
  // 누가 확정했는지는 빼고 바꾼 시각만 (현장 표 '변경' 표시 — 2026-11-01)
  const lines = (m: Record<string, OrderLine>) => Object.fromEntries(Object.entries(m).map(([k, l]) => [k, { qty: l.qty, by: "", at: l.at || "" }]));
  return {
    plan: plan ? { v: 2, date: plan.date, ...(plan.week ? { week: lite(plan.week) } : {}), ...(plan.final ? { final: lite(plan.final) } : {}) } : null,
    order: order ? { v: 2, date: order.date, provisional: lines(order.provisional), final: lines(order.final), ...(order.fail ? { fail: lines(order.fail) } : {}), ...(order.extra ? { extra: lines(order.extra) } : {}) } : null,
  };
}

/** 그날 빵마다 생산 실패 수량 (0 은 뺌) — 이름이 바뀐 빵은 새 이름으로도 찾게 newName 을 주면 그 이름으로 묶음 */
export function failQty(order: OrderDoc | null | undefined, newName = false): Map<string, number> {
  return lineQty(order?.fail, newName);
}
/** 그날 빵마다 추가 생산 수량 (0 은 뺌, failQty 와 같은 모양) */
export function extraQty(order: OrderDoc | null | undefined, newName = false): Map<string, number> {
  return lineQty(order?.extra, newName);
}
function lineQty(m: Record<string, OrderLine> | undefined, newName: boolean): Map<string, number> {
  const out = new Map<string, number>();
  for (const [n, l] of Object.entries(m || {})) {
    const q = Math.max(0, Math.round(Number(l?.qty) || 0));
    if (!q) continue;
    const k = newName ? breadNewName(n) : n;
    out.set(k, (out.get(k) || 0) + q);
  }
  return out;
}

/* ---------- 만들 목록 ---------- */

export type OrderState = "확정" | "자동" | "잠정" | "확정 전";
export interface OrderRow {
  name: string;
  /** 주간 잠정안 수량 */
  week: number | null;
  /** 매니저 잠정 확정 수량 (없으면 null) */
  provisional: number | null;
  /** 최종안 수량 (3일 전 15시) */
  suggested: number | null;
  /** 매니저 최종 확정 수량 */
  confirmed: number | null;
  /** 지금 기준 만들 수량 — 확정 · 자동 = 최종, 잠정 = 잠정 수량, 확정 전 = null */
  qty: number | null;
  state: OrderState;
}

/**
 * 그날 빵별 상태 (지금 시각 기준)
 * 확정: 매니저 최종 확정 · 자동: 최종 마감(3일 전 18시)이 지나 최종안(없으면 잠정 · 주간) 그대로
 * 잠정: 매니저 잠정 확정 또는 잠정 마감(목 18시)이 지나 주간 수량 그대로 · 확정 전: 아직 아무것도 없음
 */
export function orderRows(plan: PlanDoc | null | undefined, order: OrderDoc | null | undefined, now: Now): OrderRow[] {
  const date = plan?.date || order?.date || "";
  if (!date) return [];
  const week = new Map((plan?.week?.items || []).map((i) => [i.name, i.qty]));
  const fin = new Map((plan?.final?.items || []).map((i) => [i.name, i.qty]));
  const prov = order?.provisional || {};
  // 키친용 모닝빵 — 계획이 있는 날 기본 수량 (계획 문서에는 없음, 2026-11-04) · 최종안은 잠정 확정 수량을 이어 감
  const kq = kitchenQty(date);
  if (kq != null) {
    if (plan?.week && !week.has(KITCHEN_BREAD)) week.set(KITCHEN_BREAD, kq);
    if (plan?.final && !fin.has(KITCHEN_BREAD)) fin.set(KITCHEN_BREAD, prov[KITCHEN_BREAD]?.qty ?? kq);
  }
  const conf = order?.final || {};
  const finalPassed = passed(now, finalDay(date));
  const provPassed = passed(now, plan?.week?.madeOn || weekPlanDay(date));
  // 베이커리 생산품이 아닌 상품(딸기잼 · 블루베리잼 — rules.ts NOT_BREAD)은 이미 만든 계획 · 확정에 있어도 생산 목록에서 뺌
  const names = [...new Set([...fin.keys(), ...week.keys(), ...Object.keys(prov), ...Object.keys(conf)])].filter((n) => !NOT_BREAD.has(n));
  const rows = names.map((name): OrderRow => {
    const base = { name, week: week.get(name) ?? null, provisional: prov[name]?.qty ?? null, suggested: fin.get(name) ?? null, confirmed: conf[name]?.qty ?? null };
    if (conf[name]) return { ...base, qty: conf[name].qty, state: "확정" };
    if (finalPassed) {
      const q = plan?.final ? (fin.get(name) ?? 0) : (prov[name]?.qty ?? week.get(name) ?? 0);
      return { ...base, qty: q, state: "자동" };
    }
    if (prov[name]) return { ...base, qty: prov[name].qty, state: "잠정" };
    if (provPassed && week.has(name)) return { ...base, qty: week.get(name)!, state: "잠정" };
    return { ...base, qty: null, state: "확정 전" };
  });
  // 최종이 정해졌는데 0 개인 빵은 뺌 (최종안에서 빠진 빵) · 계획이 0 개인데 아직 수량이 없는 빵도 뺌 (매니저가 아직 기입 안 한 새 빵, 11-09 계획부터)
  return rows
    .filter((r) => !((r.state === "자동" || r.state === "확정") && !r.qty) && !(r.week === 0 && !r.qty))
    .sort((a, b) => (b.qty ?? b.week ?? 0) - (a.qty ?? a.week ?? 0) || a.name.localeCompare(b.name, "ko"));
}

/** 생산 합계 — 최종(확정 · 자동)만. 최종 전이면 null */
export function madeTotal(rows: OrderRow[]): number | null {
  rows = rows.filter((r) => !isKitchenBread(r.name)); // 키친용 모닝빵은 판매용이 아니라 생산 합계에 안 넣음
  const fin = rows.filter((r) => r.state === "확정" || r.state === "자동");
  if (!fin.length || fin.length !== rows.length) return null;
  return fin.reduce((a, r) => a + (r.qty || 0), 0);
}

/** 카톡으로 보낼 생산 명령서 글 */
export function orderText(date: string, rows: OrderRow[], label = "생산 명령서"): string {
  const [, m, d] = date.split("-").map(Number);
  const list = rows.filter((r) => (r.qty || 0) > 0);
  // 키친용 모닝빵은 판매용이 아니라 합계에 안 넣고 줄에 표시
  const total = list.reduce((a, r) => a + (isKitchenBread(r.name) ? 0 : r.qty || 0), 0);
  return [`[${m}월 ${d}일 ${label}] 총 ${total}개`, ...list.map((r) => `· ${breadLabel(r.name, date)} ${r.qty}개${isKitchenBread(r.name) ? " (판매용 아님 · 시그니처 플래터용)" : ""}${r.state === "확정" ? "" : ` (${r.state})`}`)].join("\n");
}

/** 한국 시간 지금 */
export function nowKst(d = new Date()): Now {
  const k = new Date(d.getTime() + 9 * 3600e3).toISOString();
  return { date: k.slice(0, 10), time: k.slice(11, 16) };
}

/* ---------- 결과 · 오차 → 다음 예측 ---------- */

/** 그날 빵별 결과 — 생산(확정 · 자동) · 판매 · 50% 할인 · 폐기(생산 − 판매) */
export interface BreadResult {
  name: string;
  made: number | null;
  /** 보정 전 예측 수량 (계획에 있으면) */
  base: number | null;
  sold: number;
  half: number;
  /** 정가로 팔린 개수 = 판매 − 50% 할인 */
  full: number;
  waste: number | null;
  /** 다 팔림 (판매 ≥ 생산 · 할인 없음) */
  soldOut: boolean;
  /** 마지막 판매 시각 HH:MM (다 팔렸으면 = 매진 시각). 모르는 날(2026-10-16 전에 올리고 다시 세지 않은 날)은 null */
  last?: string | null;
  /** 시그니처 플래터에 쓴 개수 (우유모닝빵만 · 11-05 부터) — 폐기에서 뺌 */
  platter?: number;
  /** 생산실패 — 생산 중 실패해 판매 전에 버린 수량 (매니저가 적은 날만, 생산보다 많을 수 없음) */
  fail?: number;
  /** 추가 생산 — 작업지시보다 더 구운 수량 (매니저가 적은 날만, made 에 들어 있음 — 2026-12-13) */
  extra?: number;
  /** 기입한 최종 생산(작업지시 + 추가 − 생산실패)보다 더 팔린 개수 — 추가 생산 기입이 빠졌거나 POS 이름이 다름 (0 이면 없음) */
  over?: number;
}

export function dayResult(board: Board, date: string, plan: PlanDoc | null | undefined, order: OrderDoc | null | undefined): BreadResult[] {
  // 지난 날이라 최종 확정 안 한 빵은 모두 '자동'
  const rows = orderRows(plan, order, { date: "9999-12-31", time: "00:00" });
  // 그날 최종 생산 = 작업지시 + 추가 생산 (2026-12-13 사장님 — 작업지시에 없던 빵을 더 구웠으면 추가 수량만)
  const extra = extraQty(order);
  const made = new Map<string, number | null>(rows.map((r) => [r.name, r.qty == null ? (extra.get(r.name) ?? null) : r.qty + (extra.get(r.name) || 0)]));
  for (const [n, q] of extra) if (!made.has(n)) made.set(n, q);
  // 생산 실패 — 판매를 시작한 수량 = 생산 − 실패 (2026-11-04 사장님)
  const failed = failQty(order);
  const failOf = (name: string) => Math.min(failed.get(name) || 0, made.get(name) ?? 0);
  // 이름이 바뀐 빵은 그날 계획 이름으로 묶어 견줌 (10-24 부터 저당팥빵으로 팔려도 11-01 까지 계획은 인절미팥빵 — breadNames.ts)
  const sold = breadSold(board, date, date);
  const halfBy = renameSum(board.report(date)?.cafe?.bakeryHalfBy || {}, date);
  const lastBy = renameLast(board.report(date)?.cafe?.bakeryLastBy || {}, date);
  const baseOf = new Map<string, number>();
  for (const it of plan?.week?.items || []) baseOf.set(it.name, it.base ?? it.qty);
  for (const it of plan?.final?.items || []) baseOf.set(it.name, it.base ?? it.qty);
  // 시그니처 플래터 — 키친용 모닝빵(× 3개분)으로 모자란 플래터는 판매 중인 우유모닝빵을 3등분해 씀 (11-05 부터, 2026-11-04 사장님)
  const kitchen = kitchenQty(date) != null ? (made.get(KITCHEN_BREAD) ?? 0) - failOf(KITCHEN_BREAD) : null;
  const short = kitchen == null ? 0 : Math.max(0, platterSold(board, date) - kitchen * PLATTER_PER_BREAD);
  const need = Math.ceil(short / PLATTER_PER_BREAD);
  // 키친용 모닝빵은 판매용이 아니라 결과(생산 · 판매 · 폐기)에 넣지 않음
  const names = [...new Set([...made.keys(), ...sold.keys()])].filter((n) => !isKitchenBread(n));
  return names
    .map((name) => {
      const m = made.get(name) ?? null;
      // 그날 짝을 못 찾은 반품 줄 등으로 개수가 마이너스면 판매 0 으로 (판매 · 할인 · 생산이 마이너스로 보이지 않게)
      const s = Math.max(0, sold.get(name) || 0);
      const h = Math.max(0, Math.min(s, halfBy[name] || 0));
      // 판매를 시작한 수량 = 생산 − 생산 실패 → 남음(폐기) = 그 수량 − 판매
      const f = m == null ? 0 : failOf(name);
      const left = m == null ? null : Math.max(0, m - f - s);
      // 우유모닝빵 — 남은 것 중 플래터에 쓴 것은 폐기가 아님 (남은 것보다 많이는 못 씀)
      const pl = kitchen != null && left != null && breadNewName(name) === PLATTER_BREAD ? Math.min(left, need) : 0;
      const over = m == null ? 0 : Math.max(0, s - (m - f));
      return { name, made: m, base: baseOf.get(name) ?? null, sold: s, half: h, full: s - h, waste: left == null ? null : left - pl, soldOut: m != null && m - f > 0 && s >= m - f && h === 0, last: lastBy[name] ? lastBy[name].slice(0, 5) : null, ...(kitchen != null && breadNewName(name) === PLATTER_BREAD ? { platter: pl } : {}), ...(m != null && order?.fail ? { fail: f } : {}), ...(m != null && order?.extra ? { extra: extra.get(name) || 0 } : {}), ...(over ? { over } : {}) };
    })
    .sort((a, b) => (b.made ?? b.sold) - (a.made ?? a.sold) || a.name.localeCompare(b.name, "ko"));
}

/** 마지막 빵 판매 시각 "HH:MM" — 빵별 마지막 판매(bakeryLastBy) 중 가장 늦은 것 (없으면 null)
    오늘 마감 전 빵 숫자가 POS 영수증 어디까지 들어왔는지 (2026-10-27 사장님: 19:45 ~ 48 에 판 빵이 20:00 숫자에 없었음) */
export function lastBreadSale(by: Record<string, string> | null | undefined): string | null {
  let last = "";
  for (const t of Object.values(by || {})) if (/^\d{2}:\d{2}/.test(t) && t > last) last = t;
  return last ? last.slice(0, 5) : null;
}

/** 그날 빵 하나의 생산(보고 앱 표시) = 판매 + 폐기 — 현장에서 그날 수량이 바뀔 수 있어 지시 수량 대신 (2026-10-13 사장님 지시)
    폐기 = 지시(확정 · 자동) − 판매(모자라면 0, 일과 중 바뀐 양은 모름) · 작업지시에 없는 상품은 폐기를 몰라 판매만 */
export function producedOf(r: BreadResult): number {
  return r.sold + (r.waste ?? 0) + (r.platter ?? 0) + (r.fail ?? 0);
}

/** 그날 합계 (B 베이커리 상세 맨 위) — 총 생산 = 정가판매 + 할인판매 + 폐기 + 플래터용(우유모닝빵, 11-05 부터) + 생산실패. 작업지시가 없는 빵뿐이면 생산 · 폐기는 null
    추가 생산(extra)은 총 생산에 이미 들어 있음 · over = 기입한 최종 생산보다 더 팔린 개수 합 */
export function breadTotals(rows: BreadResult[]): { made: number | null; full: number; half: number; waste: number | null; platter: number; fail: number; extra: number; over: number } {
  const planned = rows.filter((r) => r.made != null);
  const full = rows.reduce((a, r) => a + r.full, 0);
  const half = rows.reduce((a, r) => a + r.half, 0);
  const platter = rows.reduce((a, r) => a + (r.platter || 0), 0);
  const fail = rows.reduce((a, r) => a + (r.fail || 0), 0);
  const extra = rows.reduce((a, r) => a + (r.extra || 0), 0);
  const over = rows.reduce((a, r) => a + (r.over || 0), 0);
  const waste = planned.length ? planned.reduce((a, r) => a + (r.waste || 0), 0) : null;
  return { made: waste == null ? null : full + half + waste + platter + fail, full, half, waste, platter, fail, extra, over };
}

/** 베이커리로 셈해진 상품 하나 (B 베이커리 상세 맨 아래 목록) */
export interface BakeryProduct {
  name: string;
  /** 그날 작업지시 수량 (작업지시에 없으면 null) */
  order: number | null;
  /** 그날 판매 개수 */
  day: number;
  /** 최근 4주(그날 포함 28일) 판매 개수 */
  recent: number;
  /** 마지막으로 팔린 날 (고른 날까지 · 한 번도 없으면 null) */
  last: string | null;
}
export const RECENT_DAYS = 28;

/** 베이커리로 셈해진 상품 전체 — 그날 보고에 저장된 분류 그대로(= 베이커리 매출 · 판매 개수에 들어간 상품) + 그날 작업지시에만 있는 빵
    잼(NOT_BREAD)은 기타라 빠짐. 순서: 작업지시 있는 빵(지시 많은 순) → 그날 · 4주 많이 팔린 순 → 오래 안 팔린 것(최근 순) */
export function bakeryProducts(board: Board, date: string, plan: PlanDoc | null | undefined, order: OrderDoc | null | undefined): BakeryProduct[] {
  const ordered = new Map(orderRows(plan, order, { date: "9999-12-31", time: "00:00" }).filter((r) => !isKitchenBread(r.name)).map((r) => [r.name, r.qty]));
  const from = addDays(date, -(RECENT_DAYS - 1));
  const m = new Map<string, BakeryProduct>();
  const row = (name: string) => {
    let r = m.get(name);
    if (!r) m.set(name, (r = { name, order: ordered.get(name) ?? null, day: 0, recent: 0, last: null }));
    return r;
  };
  for (const d of [...board.byDate.keys()].filter((k) => k <= date).sort()) {
    for (const p of board.products(d, d, "베이커리")) {
      if (NOT_BREAD.has(p.name)) continue;
      // 이름이 바뀐 빵은 고른 날 기준 이름 하나로 (breadNames.ts)
      const r = row(breadNameOn(p.name, date));
      const q = Math.max(0, p.qty); // 마이너스(짝 못 찾은 반품 등)는 판매로 안 셈
      if (q > 0) r.last = d;
      if (d >= from) r.recent += q;
      if (d === date) r.day += q;
    }
  }
  for (const name of ordered.keys()) row(name);
  const rank = (r: BakeryProduct) => (r.order != null ? 0 : r.day > 0 || r.recent > 0 ? 1 : 2);
  return [...m.values()].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (b.order ?? 0) - (a.order ?? 0) ||
      b.day - a.day ||
      b.recent - a.recent ||
      (b.last || "").localeCompare(a.last || "") ||
      a.name.localeCompare(b.name, "ko"),
  );
}

/** 그날 생산이 시작됐는지 (아침 6시 = 현장 태블릿 하루 시작) — 그 뒤에 바꾸면 매니저 앱이 한 번 더 묻고, 바꾼 수량이 그날 생산 기록 (2026-11-01 사장님: 예전엔 못 바꿨음) */
export function productionStarted(date: string, now: Now): boolean {
  return now.date > date || (now.date === date && now.time >= DAY_START);
}

/** 생산이 시작된 뒤(그날 아침 6시 뒤) 바꾼 확정 줄이면 바꾼 시각 — 그날이면 "HH:MM", 그 뒤 날이면 "M/D HH:MM" · 아니면 null (2026-11-01) */
export function dayChangeAt(line: OrderLine | undefined, date: string): string | null {
  const t = line?.at ? Date.parse(line.at) : NaN;
  if (!Number.isFinite(t)) return null;
  const k = new Date(t + 9 * 3600e3).toISOString();
  const d = k.slice(0, 10), hm = k.slice(11, 16);
  if (!productionStarted(date, { date: d, time: hm })) return null;
  return d === date ? hm : `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))} ${hm}`;
}

/** 생산날 아침 6시 뒤 바꾼 빵 → 바꾼 시각 ('변경' 표시) — 수량이 최종안(없으면 잠정 · 주간안)과 다른 줄만
    (같은 수량 그대로 일괄 확정한 줄은 바뀐 것이 아님 — 2026-11-04 사장님 화면에 수량이 그대로인 빵까지 '변경'이 붙었던 것) */
export function dayChanged(plan: PlanDoc | null | undefined, order: OrderDoc | null | undefined, date: string): Map<string, string> {
  const fin = new Map((plan?.final?.items || []).map((i) => [i.name, i.qty]));
  const week = new Map((plan?.week?.items || []).map((i) => [i.name, i.qty]));
  const out = new Map<string, string>();
  for (const [name, l] of Object.entries(order?.final || {})) {
    const at = dayChangeAt(l, date);
    const before = fin.get(name) ?? order?.provisional?.[name]?.qty ?? week.get(name);
    if (at && l.qty !== before) out.set(name, at);
  }
  return out;
}

/* ---------- 현장 생산실패 기입함 (2026-11-04 사장님) ----------
   생산한 작업자가 현장 명령서(태블릿 · 근무자 화면)에서 자기가 맡은 빵의 생산실패 수량을 바로 적음 — 매니저 앱 기입도 그대로 (늦게 적은 쪽이 이김)
   floor/{키 번호}/fails/{날짜} = { date, at, json } · json = FailInbox (빵 이름 · 개수 · 시각만)
   현장은 매장 열쇠를 몰라 작업지시 확정(boards/…/orders)에 못 씀 → 수집(포스 본체 1분 반복, liveLoop)이 orders.fail 로 옮김
   매니저 앱 · 현장 표는 기입함을 바로 같이 읽음(withInbox) · 보고 앱은 옮긴 orders.fail 을 읽음 */
export const FAIL_INBOX_KIND = "astana-fail";
/** 현장에서 적은 줄의 '누가' */
export const FAIL_BY_FLOOR = "현장";
export interface FailInbox {
  kind: typeof FAIL_INBOX_KIND;
  v: 1;
  date: string;
  lines: Record<string, { qty: number; at: string }>;
}
/** 기입함 글 검사 — 모양이 다르면 null (개수 0 ~ 999 · 시각 글) */
export function asFailInbox(x: unknown, date: string): FailInbox | null {
  const o = x as FailInbox | null;
  if (!o || o.kind !== FAIL_INBOX_KIND || o.v !== 1 || o.date !== date || typeof o.lines !== "object" || !o.lines) return null;
  const lines: FailInbox["lines"] = {};
  for (const [n, l] of Object.entries(o.lines)) {
    const q = Number(l?.qty);
    if (!n || NOT_BREAD.has(n) || !Number.isInteger(q) || q < 0 || q > 999 || typeof l?.at !== "string" || !Number.isFinite(Date.parse(l.at))) continue;
    lines[n] = { qty: q, at: l.at };
  }
  return { kind: FAIL_INBOX_KIND, v: 1, date, lines };
}
/** 기입함에 빵 하나 적기 (있던 줄에 더해 씀) */
export function failInboxPut(inbox: FailInbox | null | undefined, date: string, name: string, qty: number, at: string): FailInbox {
  return { kind: FAIL_INBOX_KIND, v: 1, date, lines: { ...(inbox?.date === date ? inbox.lines : {}), [name]: { qty: Math.max(0, Math.round(qty) || 0), at } } };
}
/** 기입함에서 작업지시 확정(orders.fail)으로 옮길 줄 — 확정 쪽에 없거나 기입함이 더 늦게 적은 줄만 (없으면 null) */
export function failSyncLines(order: OrderDoc | null | undefined, inbox: FailInbox | null | undefined): Record<string, OrderLine> | null {
  if (!inbox) return null;
  const out: Record<string, OrderLine> = {};
  for (const [n, l] of Object.entries(inbox.lines)) {
    const had = order?.fail?.[n];
    const hadAt = had?.at ? Date.parse(had.at) : NaN;
    if (had && Number.isFinite(hadAt) && hadAt >= Date.parse(l.at)) continue;
    if (had && had.qty === l.qty && had.at === l.at) continue;
    out[n] = { qty: l.qty, by: FAIL_BY_FLOOR, at: l.at };
  }
  return Object.keys(out).length ? out : null;
}
/** 작업지시 확정 + 현장 기입함 (늦게 적은 쪽) — 매니저 앱 · 현장 표가 바로 보이게 */
export function withInbox(order: OrderDoc | null | undefined, inbox: FailInbox | null | undefined, date: string): OrderDoc | null {
  const lines = failSyncLines(order, inbox);
  if (!lines) return order ?? null;
  const base = order ?? emptyOrder(date);
  return { ...base, fail: { ...(base.fail || {}), ...lines } };
}
/** 그날 생산실패를 적을 수 있는지 — 그날 아침 6시 뒤 ~ 다음 날 (현장 명령서 · 보안 규칙과 같은 기간) */
export function failOpen(date: string, now: Now): boolean {
  return productionStarted(date, now) && now.date <= addDays(date, 1);
}

/** 현장 표 칸 이름 — 오늘 생산 · 내일 생산준비 · N일 뒤(오늘을 1일째로 — 모레 = 3일 뒤) · 지난 날 '생산' (날짜를 넘겨 볼 때, 2026-11-01) */
export function floorLabel(date: string, today: string): string {
  if (date === today) return "오늘 생산";
  if (date === addDays(today, 1)) return "내일 생산준비";
  if (date < today) return "생산";
  return `${Math.round((Date.parse(date) - Date.parse(today)) / 864e5) + 1}일 뒤`;
}
/** 현장 표에서 최종 수량인 칸 — 오늘 · 내일 · 지난 날 (그 뒤는 잠정, 소폭 바뀔 수 있음) */
export function floorFinal(date: string, today: string): boolean {
  return date <= addDays(today, 1);
}

/* ---------- 같은 요일 결과로 ±1 (2026-10-12 사장님 규칙) ----------
   남은 빵은 그날 모두 폐기. 빵마다 그날 결과 한 칸 — 매진 목표 20:40 (2026-10-16 사장님: 20:30 → 20:40, 상황에 따라 다시 정함):
   결제가 20:30 부터 몰려 20:40 쯤 끝나므로, 20:30 할인 때 빵이 조금 남아 있다가 20:40 쯤 다 팔리는 것이 목표
   - 20:40 전에 다 팔림(지시 수량 이상 팔림 · 마지막 판매가 20:40 전) → +1
   - 20:40 뒤에 다 팔림 → 그대로
   - 폐기가 생김(지시 수량보다 덜 팔림) → −1
   10-26 계획부터 적용 (2026-10-17 사장님 — 10-19 ~ 10-25 는 근무자가 이미 준비를 시작해 예전 기준 그대로)
   → 10-19 결과부터 20:40 으로 봄(SELL_OUT_RULE_FROM, 7일 뒤 같은 요일 = 10-26 계획). 그 전 결과 · 마지막 판매 시각을 모르는 날은
   예전 규칙(할인 없이 매진 +1 · 할인 있으며 매진 그대로)
   칸은 다음 같은 요일에만 씀 (월요일 결과 → 다음 월요일. 평일에 낀 공휴일은 공휴일끼리) — 손님 예측 위에 칸 × 생산 단위(몽블랑 5개)를 더함
   칸은 계획(plans 의 step)에 남겨 다음 같은 요일이 이어 받음 · 예측의 ±30% 안으로 묶음
   최종안은 3일 전에 정하므로 7일 전 같은 요일 결과는 늘 들어옴 */
export const STEP_LIMIT = 0.3;
/** 매진 목표 시각 (한국 시간) — 이보다 일찍 다 팔리면 다음 같은 요일 +1 */
export const SELL_OUT_TARGET = "20:40";
/** 매진 목표로 보는 첫 결과 날 — 10-19 결과 → 10-26 계획부터 (그 전 결과는 예전 규칙) */
export const SELL_OUT_RULE_FROM = "2026-10-19";

/** 같은 요일 묶음 — 요일마다 따로, 평일에 낀 공휴일 · 대체 휴일은 '공휴일'끼리 (주말은 그 요일) */
export function stepGroup(date: string): string {
  const w = weekday(date);
  if (w >= 1 && w <= 5 && dayKind(date) === "휴일") return "공휴일";
  return WEEKDAY_KO[w];
}

/** 그날보다 앞선 같은 묶음 날들 (가까운 순, n 개 · 공휴일은 1년 안) */
export function sameGroupBefore(date: string, n = 8): string[] {
  const g = stepGroup(date);
  const out: string[] = [];
  const by = g === "공휴일" ? 1 : 7;
  for (let d = addDays(date, -by), i = 0; out.length < n && i < 400; d = addDays(d, -by), i++) if (stepGroup(d) === g) out.push(d);
  return out;
}

/** 빵 하나의 그 날(date) 결과 → 한 칸 (+1 · 0 · −1). 작업지시에 없었거나 0개면 null */
export function stepOf(r: BreadResult, date: string): number | null {
  if (!r.made) return null;
  // 생산 실패(판매 전에 버린 것)는 남은 빵이 아님 — 판매를 시작한 수량과 견줌 (2026-11-04)
  if (r.sold < r.made - (r.fail || 0)) return -1;
  if (r.last && date >= SELL_OUT_RULE_FROM) return r.last.slice(0, 5) < SELL_OUT_TARGET ? 1 : 0;
  return r.half > 0 ? 0 : 1;
}

/** 이미 센 계획 단계에 칸만 다시 (규칙이 바뀌어 같은 요일 칸이 달라졌을 때 — 예측 base 는 그대로) · 칸 × 단위 · ±30% · 합계 다시 */
export function restep(st: PlanStep, steps: Record<string, number>): PlanStep {
  const byNew = stepsByNew(steps);
  const items = st.items.map((it) => {
    const base = it.base ?? it.qty;
    const k = clampStep(it.name, base, byNew[breadNewName(it.name)] ?? 0);
    const { step: _old, ...rest } = it;
    return { ...rest, qty: snapUnit(it.name, base + k * breadUnit(it.name)), base, ...(k ? { step: k } : {}) };
  });
  return { ...st, items, total: items.reduce((a, b) => a + b.qty, 0) };
}

/** 이미 센 계획에 올림 단위(시나몬롤 10 · 우유모닝빵 2, 11-02 부터) · 평일 합계 범위만 다시 — 다른 빵 수량 · 칸 · 예측은 그대로
 *  (규칙이 바뀐 날 이미 매니저 앱에 보인 계획에, 2026-10-22 — apps/collector/src/plan.ts PLAN_REROUND) */
export function reround(st: PlanStep, date: string): PlanStep {
  let items = st.items.map((it) => (roundUpUnit(it.name, date) > 1 ? { ...it, qty: snapUnit(it.name, it.qty, undefined, undefined, date) } : it));
  const band = breadBandOf(date);
  if (band) items = fitTotal(items, band[0], band[1], date);
  return { ...st, items, total: items.reduce((a, b) => a + b.qty, 0) };
}

/** 이미 나간 계획에 올림 단위만 (그 빵만 올림 — 다른 빵 · 합계 범위 · 칸은 그대로, 2026-10-25 팥앙금샌드 4개 단위). 바뀐 것이 없으면 그대로 */
export function roundUnitOnly(st: PlanStep, date: string): PlanStep {
  let changed = false;
  const items = st.items.map((it) => {
    const u = roundUpUnit(it.name, date);
    if (u <= 1 || it.qty % u === 0) return it;
    changed = true;
    return { ...it, qty: snapUnit(it.name, it.qty, undefined, undefined, date) };
  });
  return changed ? { ...st, items, total: items.reduce((a, b) => a + b.qty, 0) } : st;
}

/** 이미 확정한 수량(잠정 · 최종)에 올림 단위 — 매니저가 계획 수량 그대로 확정했으면 올림, 매니저가 고친 수량이면 그대로 (2026-10-25 사장님)
 *  plan = 올리기 전 계획 (잠정은 주간안, 최종은 최종안 수량과 견줌) · kept = 매니저가 고쳐 그대로 둔 빵 */
export function roundUnitOrder(order: OrderDoc, plan: PlanDoc | null, by: string, at: string): { order: OrderDoc; changed: string[]; kept: string[] } {
  const date = order.date;
  const changed: string[] = [];
  const kept: string[] = [];
  const fix = (lines: Record<string, OrderLine>, ref: PlanStep | undefined) => {
    const out: Record<string, OrderLine> = {};
    for (const [name, l] of Object.entries(lines)) {
      const u = roundUpUnit(name, date);
      if (u <= 1 || l.qty % u === 0) {
        out[name] = l;
        continue;
      }
      const planned = ref?.items.find((i) => i.name === name)?.qty;
      if (planned !== l.qty) {
        out[name] = l;
        kept.push(name);
        continue;
      }
      out[name] = { qty: snapUnit(name, l.qty, undefined, undefined, date), by, at };
      changed.push(name);
    }
    return out;
  };
  const next = { ...order, provisional: fix(order.provisional, plan?.week), final: fix(order.final, plan?.final) };
  return { order: changed.length ? next : order, changed, kept };
}

/** 칸을 예측의 ±30% 안으로 (적어도 ±1 칸은 허용) */
export function clampStep(name: string, base: number, k: number): number {
  const lim = Math.max(1, Math.floor((base * STEP_LIMIT) / breadUnit(name)));
  return Math.max(-lim, Math.min(lim, Math.round(k)));
}

/** 그날 계획에 쓴 빵별 칸 (최종안 → 없으면 주간안) */
export function planSteps(plan: PlanDoc | null | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const it of (plan?.final || plan?.week)?.items || []) if (it.step) out[it.name] = it.step;
  return out;
}

/** 다음 같은 요일에 쓸 빵별 칸 = 앞 같은 요일 계획의 칸 + 그날 결과(쓸 수 있는 실적이 있으면). 0 인 빵은 뺌 */
export function nextSteps(board: Board, asOf: string, prev: { date: string; plan: PlanDoc | null; order: OrderDoc | null } | null): Record<string, number> {
  if (!prev) return {};
  const out = planSteps(prev.plan);
  if (prev.date <= asOf && board.report(prev.date)?.cafe)
    for (const r of dayResult(board, prev.date, prev.plan, prev.order)) {
      const k = stepOf(r, prev.date);
      if (k) out[r.name] = (out[r.name] || 0) + k;
    }
  for (const n of Object.keys(out)) if (!out[n]) delete out[n];
  return out;
}

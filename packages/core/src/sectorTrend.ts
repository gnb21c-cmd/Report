/* ---------- 섹터 시장 흐름 — 월 · 연 · 주 (2026-12-31 사장님) ----------
   "각 섹터 클릭시 시장 흐름 월, 년 시장 판단을 해볼 그래프 표 +- 수치정보를 나타나게 해주고, 성장, 하락, 유지 등 유의미성 분석정보를
   나타내게 해줘. B, 그룹웨어 모두" → 섹터 상세 '시장 흐름' 칸:
     ① 달마다 (최근 13달) 올해 · 작년 같은 달(달력 날짜 — 이번 달은 1일 ~ 마감일끼리) · ± · ±% · 요일 구성 맞춤 ±%
        (요일 맞춤 = 작년 그달 평일 · 휴일 하루 평균 × 올해 그달 평일 · 휴일 날 수 — 주말 · 공휴일 수가 다른 달끼리 견줄 때 차이를 덜어 냄)
     ② 해마다 — 그해 합계(올해는 1월 1일 ~ 마감일) · 작년 같은 기간 · ±%
     ③ 주마다 (최근 12주, 월 ~ 일) 올해 ÷ 작년 같은 주(364일 전 — 같은 요일끼리)
     ④ 판단 두 가지 — 작년 대비 비율(로그)의 평균 · 흔들림(표준오차)으로:
        - 최근 12주 (③) · 지난 12달 (① 요일 구성 맞춤) 각각
        - 견줄 칸이 6개 이상이고, 평균이 흔들림의 2배(표준오차 × 2) 밖이며 3% 넘게 다르면 → '성장' / '하락' (유의미)
        - 아니면 '유지' (변동 범위 안), 견줄 칸이 모자라면 '판단 보류'
        - 최근 4주(3달) · 그 앞을 나눠 오름 · 내림이 빨라지는지 느려지는지 · 12달과 12주가 엇갈리면 '흐름이 바뀌는 중'
   - 견주지 않는 칸: 설 · 추석이 어느 한쪽 주 · 달에만 든 칸 · **작년과 메뉴 · 분류 구성이 크게 다른 기간**
     (그 섹터가 카페 매출(바리스타 + 베이커리 + 키친)에서 차지하는 몫이 작년의 1.5배 넘게 · 3분의 2 밑으로 — 키친 메뉴가 들어오기 전과 견준 달은
     키친 '+600%' 처럼 뜻 없는 숫자. 기타는 총 매출에서의 몫으로)
   - 키즈입장은 금액 대신 입장객 수로 봄 — 2026-03 까지는 교환권 방식이라 같은 사람 수라도 금액이 다름 (입장객 = kidsPeople)
   - 자료가 그 기간 날의 80% 에 못 미치면 그 칸은 견주지 않음(—) */
import { addDays, addMonths, dayRange, lyCalendar, monthOf, weekday } from "./dates";
import { kidsPeopleHas, type Board, type BoxKey, type Metrics } from "./metrics";
import { holidayName, isOffDay } from "./rules";

export const SECTOR_TREND_MONTHS = 13;
export const SECTOR_TREND_WEEKS = 12;
/** 판단에 필요한 견줄 주 · 달 수 · 유의미 기준 (표준오차 배수) · 최소 변화 */
export const SECTOR_TREND_MIN_WEEKS = 6;
export const SECTOR_TREND_MIN_MONTHS = 6;
export const SECTOR_TREND_T = 2;
export const SECTOR_TREND_MIN_PCT = 0.03;
/** 몫이 작년의 이 배수 밖이면 '구성 다름' */
export const SECTOR_SHARE_BREAK = 1.5;
/** 기간 날 가운데 자료가 있어야 하는 몫 */
const COVER = 0.8;
/** 알려진 구성 바뀜 기간 — 이 기간과 견주는 칸은 견주지 않음 (키친 메뉴가 들어오며 키친 몫이 크게 늘고 베이커리 몫이 줄어든 때) */
export const SECTOR_KNOWN_BREAKS: readonly { from: string; to: string; boxes: readonly BoxKey[]; why: string }[] = [
  { from: "2025-09-01", to: "2025-11-30", boxes: ["베이커리", "키친"], why: "키친 메뉴가 들어오며 베이커리 · 키친 나눔이 바뀐 때(2025-09 ~ 11)" },
];

export type SectorTrendKind = "성장" | "하락" | "유지" | "판단 보류";
export interface SectorDayKinds {
  weekday: number;
  holiday: number;
}
/** 작년과 견주기 어려운 까닭 (없으면 견줌) */
export interface SectorBreak {
  why: string;
  /** 그 섹터 몫 — 올해 · 작년 (0 ~ 1) */
  share?: number;
  lyShare?: number;
}
export interface SectorTrendMonth {
  month: string;
  from: string;
  to: string;
  /** 이번 달 — 1일 ~ 마감일까지 */
  partial: boolean;
  ty: number | null;
  ly: number | null;
  chg: number | null;
  days: SectorDayKinds;
  lyDays: SectorDayKinds;
  /** 요일 구성을 올해에 맞춘 작년 · ±% */
  adjLy: number | null;
  adjChg: number | null;
  broken?: SectorBreak;
  /** 설 · 추석이 한쪽 달에만 있음 — 판단에서 빼고 표에 표시 */
  lunar?: string;
}
export interface SectorTrendYear {
  year: string;
  from: string;
  to: string;
  partial: boolean;
  total: number | null;
  ly: number | null;
  chg: number | null;
  /** 그 기간 안에 구성이 크게 다른 달이 있음 */
  broken?: SectorBreak;
}
export interface SectorTrendWeek {
  from: string;
  to: string;
  ty: number | null;
  ly: number | null;
  /** 올해 ÷ 작년 − 1 */
  chg: number | null;
  /** 판단에서 뺀 까닭 */
  skip?: string;
}
export interface SectorTrendVerdict {
  kind: SectorTrendKind;
  /** 최근 주들 작년 대비 평균 변화 · 흔들림 범위(평균 ± 표준오차 × 2) */
  pct: number | null;
  lo: number | null;
  hi: number | null;
  /** 견준 주 · 늘어난 주 · 줄어든 주 · 뺀 주 */
  n: number;
  up: number;
  down: number;
  skipped: number;
  t: number | null;
  /** 최근 4주 · 그 앞 주들 평균 변화 */
  recent: number | null;
  before: number | null;
  pace: "가속" | "둔화" | "비슷" | null;
  lines: string[];
}
export interface SectorTrend {
  box: BoxKey;
  date: string;
  /** 키즈입장은 입장객(명), 나머지는 금액(원) */
  unit: "원" | "명";
  months: SectorTrendMonth[];
  years: SectorTrendYear[];
  weeks: SectorTrendWeek[];
  /** 최근 12주 판단 · 지난 12달 판단 */
  verdict: SectorTrendVerdict;
  monthVerdict: SectorTrendVerdict;
  /** 12달과 12주가 엇갈리거나 이어지면 그 한 줄 */
  turn?: string;
  /** 베이커리 · 키친 — 둘의 합계로 본 판단 (둘 사이 나눔이 바뀐 때를 넘어) */
  pair?: { label: string; verdict: SectorTrendVerdict; monthVerdict: SectorTrendVerdict; turn?: string };
}

/** 그날 그 섹터 자료가 있는지 */
function hasBox(board: Board, d: string, box: TrendKey): boolean {
  const r = board.report(d);
  if (!r) return false;
  if (box === "키즈입장료") return kidsPeopleHas(board, d);
  if (box === "기타") return !!(r.cafe || r.extra);
  return !!r.cafe;
}
/** 섹터 · 또는 베이커리 + 키친 합(구성 바뀜을 넘어 견주려고) */
type TrendKey = BoxKey | "베이커리+키친";
/** 그날 값 — 키즈입장은 입장객 수 */
const valueOf = (m: Metrics, box: TrendKey) => (box === "키즈입장료" ? m.kidsPeople : box === "베이커리+키친" ? m.box.베이커리 + m.box.키친 : m.box[box]);
/** 그 섹터의 몫 — 카페 섹터는 카페 매출(바리스타 + 베이커리 + 키친)에서, 기타는 총 매출에서 · 키즈는 없음 */
function shareOf(m: Metrics, box: TrendKey): number | null {
  if (box === "키즈입장료" || box === "베이커리+키친") return null;
  const base = box === "기타" ? m.total : m.box.바리스타 + m.box.베이커리 + m.box.키친;
  return base > 0 ? m.box[box] / base : null;
}
interface Span {
  total: number | null;
  days: SectorDayKinds;
  /** 평일 · 휴일 하루 평균 */
  avg: { weekday: number | null; holiday: number | null };
  share: number | null;
}
/** from ~ to 합계 (자료가 COVER 못 미치면 total null) · 평일 · 휴일 날 수와 하루 평균 · 섹터 몫 */
function span(board: Board, from: string, to: string, box: TrendKey): Span {
  const all = dayRange(from, to);
  let total = 0;
  let have = 0;
  const days = { weekday: 0, holiday: 0 };
  const sum = { weekday: 0, holiday: 0 };
  for (const d of all) {
    if (!hasBox(board, d, box)) continue;
    const v = valueOf(board.day(d), box);
    const k = isOffDay(d) ? "holiday" : "weekday";
    total += v;
    have++;
    days[k]++;
    sum[k] += v;
  }
  const ok = all.length > 0 && have / all.length >= COVER;
  return {
    total: ok ? total : null,
    days,
    avg: { weekday: days.weekday ? sum.weekday / days.weekday : null, holiday: days.holiday ? sum.holiday / days.holiday : null },
    share: ok ? shareOf(board.range(from, to), box) : null,
  };
}
/** 알려진 구성 바뀜 기간에 들거나 몫이 작년과 크게 다르면 그 까닭 */
function breakOf(ty: Span, ly: Span, box: TrendKey, lyFrom: string, lyTo: string): SectorBreak | undefined {
  const known = SECTOR_KNOWN_BREAKS.find((k) => (k.boxes as readonly string[]).includes(box) && lyFrom <= k.to && lyTo >= k.from);
  if (known) return { why: known.why, ...(ty.share != null && ly.share != null ? { share: ty.share, lyShare: ly.share } : {}) };
  if (ty.share == null || ly.share == null) return undefined;
  const r = ly.share > 0 ? ty.share / ly.share : Infinity;
  if (r <= SECTOR_SHARE_BREAK && r >= 1 / SECTOR_SHARE_BREAK) return undefined;
  return { why: "작년과 메뉴 · 분류 구성이 크게 다름", share: ty.share, lyShare: ly.share };
}
const chgOf = (now: number | null, before: number | null) => (now != null && before != null && before > 0 ? now / before - 1 : null);
const lastDayOf = (month: string) => addDays(addMonths(month, 1) + "-01", -1);
const pctText = (r: number) => `${r > 0 ? "+" : ""}${(r * 100).toFixed(1)}%`;
const sharePct = (x: number) => `${Math.round(x * 100)}%`;
const LUNAR = /설날|추석/;
const lunarIn = (from: string) => dayRange(from, addDays(from, 6)).some((d) => LUNAR.test(holidayName(d) || ""));

/** 설 · 추석이 기간 안에 있는지 (이름으로) */
const lunarSet = (from: string, to: string) => {
  const out = new Set<string>();
  for (const d of dayRange(from, to)) {
    const n = holidayName(d) || "";
    if (/설날/.test(n)) out.add("설");
    else if (/추석/.test(n)) out.add("추석");
  }
  return out;
};
/** 한쪽 달에만 든 설 · 추석 */
function lunarOf(from: string, to: string, lyFrom: string, lyTo: string): string | undefined {
  const a = lunarSet(from, to);
  const b = lunarSet(lyFrom, lyTo);
  const out: string[] = [];
  for (const x of ["설", "추석"]) {
    if (a.has(x) && !b.has(x)) out.push(`${x}이 올해 달에만 있음`);
    if (b.has(x) && !a.has(x)) out.push(`${x}이 작년 같은 달에만 있음`);
  }
  return out.length ? out.join(" · ") : undefined;
}

/** 섹터 시장 흐름 (위 설명) — date = 마감일 */
export function sectorTrend(board: Board, box: BoxKey, date: string): SectorTrend {
  const unit = box === "키즈입장료" ? "명" : "원";
  const months = monthsOf(board, box, date);
  // ② 해마다 — 자료가 있는 첫 해부터 · 그 기간 안 달 가운데 구성이 크게 다른 달이 있으면 표시
  const years: SectorTrendYear[] = [];
  const y = Number(date.slice(0, 4));
  for (let yy = y - 3; yy <= y; yy++) {
    const from = `${yy}-01-01`;
    const partial = yy === y;
    const to = partial ? date : `${yy}-12-31`;
    const s = span(board, from, to, box);
    if (s.total == null && !years.length) continue;
    const l = span(board, lyCalendar(from), lyCalendar(to), box);
    let broken: SectorBreak | undefined;
    if (l.total != null)
      for (let mo = `${yy}-01`; mo <= monthOf(to); mo = addMonths(mo, 1)) {
        const mTo = mo === monthOf(to) ? to : lastDayOf(mo);
        const a = span(board, `${mo}-01`, mTo, box);
        const b = span(board, lyCalendar(`${mo}-01`), lyCalendar(mTo), box);
        broken = breakOf(a, b, box, lyCalendar(`${mo}-01`), lyCalendar(mTo));
        if (broken) break;
      }
    years.push({ year: String(yy), from, to, partial, total: s.total, ly: l.total, chg: chgOf(s.total, l.total), ...(broken ? { broken } : {}) });
  }
  const weeks = weeksOf(board, box, date);
  const verdict = sectorVerdict(weeks, box);
  const monthVerdict = sectorMonthVerdict(months, years, box);
  // 베이커리 · 키친 — 둘 사이 나눔이 바뀐 때를 넘어 견주려고 합계로도 판단
  let pair: SectorTrend["pair"];
  if (box === "베이커리" || box === "키친") {
    const pm = monthsOf(board, "베이커리+키친", date);
    const pv = sectorVerdict(weeksOf(board, "베이커리+키친", date), "베이커리+키친");
    const pmv = sectorMonthVerdict(pm, [], "베이커리+키친");
    const pt = turnOf(pv, pmv);
    pair = { label: "베이커리 + 키친 합계", verdict: pv, monthVerdict: pmv, ...(pt ? { turn: pt } : {}) };
    if (verdict.kind === "판단 보류" || monthVerdict.kind === "판단 보류")
      verdict.lines.splice(1, 0, `베이커리 · 키친 나눔이 바뀐 때와 겹친 주 · 달이 많아 따로는 견주기 어려움 — 아래 '${pair.label}' 판단으로 보세요`);
  }
  const turn = turnOf(verdict, monthVerdict);
  return { box, date, unit, months, years, weeks, verdict, monthVerdict, ...(turn ? { turn } : {}), ...(pair ? { pair } : {}) };
}
/** ① 최근 13달 — 이번 달은 1일 ~ 마감일 · 작년 같은 달은 달력 같은 날끼리 */
function monthsOf(board: Board, box: TrendKey, date: string): SectorTrendMonth[] {
  const months: SectorTrendMonth[] = [];
  const m0 = monthOf(date);
  for (let i = SECTOR_TREND_MONTHS - 1; i >= 0; i--) {
    const month = addMonths(m0, -i);
    const from = `${month}-01`;
    const partial = i === 0;
    const to = partial ? date : lastDayOf(month);
    const lyFrom = lyCalendar(from);
    const lyTo = lyCalendar(to);
    const ty = span(board, from, to, box);
    const lyS = span(board, lyFrom, lyTo, box);
    let adjLy: number | null = null;
    if (ty.total != null && lyS.total != null) {
      const w = lyS.avg.weekday ?? lyS.avg.holiday;
      const h = lyS.avg.holiday ?? lyS.avg.weekday;
      if (w != null && h != null) adjLy = w * ty.days.weekday + h * ty.days.holiday;
    }
    const broken = breakOf(ty, lyS, box, lyFrom, lyTo);
    const lunar = lunarOf(from, to, lyFrom, lyTo);
    months.push({
      month,
      from,
      to,
      partial,
      ty: ty.total,
      ly: lyS.total,
      chg: chgOf(ty.total, lyS.total),
      days: ty.days,
      lyDays: lyS.days,
      adjLy: adjLy != null ? Math.round(adjLy) : null,
      adjChg: chgOf(ty.total, adjLy),
      ...(broken ? { broken } : {}),
      ...(lunar ? { lunar } : {}),
    });
  }
  return months;
}
/** ③ 최근 12주 (월 ~ 일) — 마감일이 일요일이면 그 주까지, 아니면 지난 일요일까지 · 작년 같은 주 = 364일 전 */
function weeksOf(board: Board, box: TrendKey, date: string): SectorTrendWeek[] {
  const weeks: SectorTrendWeek[] = [];
  const back = weekday(date); // 0 = 일
  const lastSun = addDays(date, back === 0 ? 0 : -back);
  for (let i = SECTOR_TREND_WEEKS - 1; i >= 0; i--) {
    const to = addDays(lastSun, -7 * i);
    const from = addDays(to, -6);
    const lyFrom = addDays(from, -364);
    const lyTo = addDays(lyFrom, 6);
    const a = span(board, from, to, box);
    const b = span(board, lyFrom, lyTo, box);
    const skip = lunarIn(from) !== lunarIn(lyFrom) ? "설 · 추석이 한쪽 주에만 있음" : breakOf(a, b, box, lyFrom, lyTo)?.why;
    weeks.push({ from, to, ty: a.total, ly: b.total, chg: chgOf(a.total, b.total), ...(skip ? { skip } : {}) });
  }
  return weeks;
}

interface Sample {
  chg: number | null;
  ty: number | null;
  skip?: string;
}
/** 판단 한 가지 — 칸마다 작년 대비 비율(로그)의 평균 · 표준오차 */
function judge(items: Sample[], o: { word: "주" | "달"; min: number; recentN: number; head: (n: number) => string; cmp: string }): SectorTrendVerdict {
  const use = items.filter((w) => !w.skip && w.chg != null && w.ty != null && w.ty > 0);
  const skipped = items.filter((w) => w.skip).length;
  const logs = use.map((w) => Math.log(1 + (w.chg as number)));
  const n = logs.length;
  const up = use.filter((w) => (w.chg as number) > 0).length;
  const down = use.filter((w) => (w.chg as number) < 0).length;
  const lines: string[] = [];
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const skipNote = skipped ? ` (${skipped}${o.word}${o.word === "주" ? "는" : "은"} 뺌 — ${[...new Set(items.filter((w) => w.skip).map((w) => w.skip))].join(" · ")})` : "";
  if (n < o.min) {
    lines.push(`${o.cmp}${o.word === "주" ? "와" : "과"} 견줄 수 있는 ${o.word}${o.word === "주" ? "가" : "이"} ${n}${o.word}뿐이라 판단을 미룹니다 — ${o.min}${o.word} 이상 필요${skipNote}.`);
    return { kind: "판단 보류", pct: null, lo: null, hi: null, n, up, down, skipped, t: null, recent: null, before: null, pace: null, lines };
  }
  const m = mean(logs);
  const sd = Math.sqrt(logs.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1));
  const se = sd / Math.sqrt(n);
  const t = se > 0 ? m / se : m === 0 ? 0 : m > 0 ? Infinity : -Infinity;
  const pct = Math.exp(m) - 1;
  const lo = Math.exp(m - SECTOR_TREND_T * se) - 1;
  const hi = Math.exp(m + SECTOR_TREND_T * se) - 1;
  const sig = Math.abs(t) >= SECTOR_TREND_T && Math.abs(pct) >= SECTOR_TREND_MIN_PCT;
  const kind: SectorTrendKind = sig ? (pct > 0 ? "성장" : "하락") : "유지";
  const recentLogs = logs.slice(-o.recentN);
  const beforeLogs = logs.slice(0, -o.recentN);
  const recent = recentLogs.length ? Math.exp(mean(recentLogs)) - 1 : null;
  const before = beforeLogs.length >= 2 ? Math.exp(mean(beforeLogs)) - 1 : null;
  let pace: SectorTrendVerdict["pace"] = null;
  if (recent != null && before != null) {
    const d = recent - before;
    pace = Math.abs(d) < 0.03 ? "비슷" : (pct >= 0 ? d > 0 : d < 0) ? "가속" : "둔화";
  }
  lines.push(
    `${o.head(n)}${o.cmp}보다 평균 ${pctText(pct)} (흔들림 범위 ${pctText(lo)} ~ ${pctText(hi)}) · ${n}${o.word} 가운데 ${up}${o.word} 늘고 ${down}${o.word} 줄어듦 → ` +
      (kind === "유지" ? "변동 범위 안 — 유지" : `유의미한 ${kind}`) +
      skipNote,
  );
  if (recent != null && before != null)
    lines.push(
      `최근 ${recentLogs.length}${o.word} ${pctText(recent)} · 그 앞 ${beforeLogs.length}${o.word} ${pctText(before)} → ${
        pace === "비슷" ? "흐름이 비슷함" : pace === "가속" ? (pct >= 0 ? "오름세가 빨라짐" : "내림세가 빨라짐") : pct >= 0 ? "오름세가 느려짐" : "내림세가 느려짐"
      }`,
    );
  return { kind, pct, lo, hi, n, up, down, skipped, t: Number.isFinite(t) ? t : null, recent, before, pace, lines };
}
const whatOf = (box: TrendKey) => (box === "키즈입장료" ? "입장객" : box === "베이커리+키친" ? "베이커리 + 키친 합계" : "매출");
const subj = (what: string) => `${what}${what.endsWith("계") ? "가" : "이"} `;

/** ④-1 최근 12주 판단 */
export function sectorVerdict(weeks: SectorTrendWeek[], box: TrendKey): SectorTrendVerdict {
  return judge(weeks, { word: "주", min: SECTOR_TREND_MIN_WEEKS, recentN: 4, head: (n) => `최근 ${n}주 ${subj(whatOf(box))}`, cmp: "작년 같은 주" });
}
/** ④-2 지난 12달 판단 — 요일 구성 맞춤 ±% · 구성 다름 · 설 · 추석이 한쪽 달에만 · 10일이 안 된 이번 달은 뺌 (+ 달 · 해 한 줄) */
export function sectorMonthVerdict(months: SectorTrendMonth[], years: SectorTrendYear[], box: TrendKey): SectorTrendVerdict {
  const last = months.slice(-12);
  const items: Sample[] = last.map((x) => {
    const skip = x.broken?.why ?? x.lunar ?? (x.partial && Number(x.to.slice(8, 10)) < 10 ? "이번 달은 아직 10일이 안 됨" : undefined);
    return { chg: x.adjChg ?? x.chg, ty: x.ty, ...(skip ? { skip } : {}) };
  });
  const v = judge(items, { word: "달", min: SECTOR_TREND_MIN_MONTHS, recentN: 3, head: (n) => `지난 12달 가운데 견준 ${n}달 ${subj(whatOf(box))}`, cmp: "작년 같은 달(요일 구성 맞춤)" });
  v.lines.push(...extra(months, years, box));
  return v;
}
/** 12달과 12주가 엇갈리거나 이어지는지 한 줄 */
function turnOf(w: SectorTrendVerdict, m: SectorTrendVerdict): string | undefined {
  if (w.pct == null || m.pct == null) return undefined;
  const mText = `지난 12달 평균 ${pctText(m.pct)}(${m.kind})`;
  const wText = `최근 12주 ${pctText(w.pct)}(${w.kind})`;
  if ((w.kind === "성장" || w.kind === "하락") && w.kind === m.kind) return `${mText} · ${wText} — ${w.kind} 흐름이 이어짐`;
  if (w.kind === "성장" && m.pct <= 0) return `${mText}였는데 ${wText} — 흐름이 오름으로 바뀌는 중`;
  if (w.kind === "하락" && m.pct >= 0) return `${mText}였는데 ${wText} — 흐름이 내림으로 바뀌는 중`;
  if (w.kind === "유지" && (m.kind === "성장" || m.kind === "하락")) return `${mText}였는데 ${wText} — ${m.kind === "성장" ? "오름" : "내림"}세가 멈춤`;
  return undefined;
}
/** 판단 아래 덧붙이는 달 · 해 한 줄 */
function extra(months: SectorTrendMonth[], years: SectorTrendYear[], box: TrendKey): string[] {
  const out: string[] = [];
  const last3 = months.filter((x) => !x.broken && (x.adjChg != null || x.chg != null)).slice(-3);
  if (last3.length)
    out.push(
      `최근 달 작년 같은 달 대비 (요일 구성 맞춤): ${last3
        .map((x) => `${Number(x.month.slice(5, 7))}월${x.partial ? "(마감일까지)" : ""} ${pctText((x.adjChg ?? x.chg) as number)}${x.lunar ? `(${x.lunar})` : ""}`)
        .join(" · ")}`,
    );
  const yr = years[years.length - 1];
  if (yr?.chg != null)
    out.push(
      yr.broken
        ? `${yr.year}년 누계 작년 같은 기간보다 ${pctText(yr.chg)} — 다만 작년 일부 달은 구성이 달라 참고만 (${yr.broken.why}${yr.broken.share != null && yr.broken.lyShare != null ? ` · 이 섹터 몫 작년 ${sharePct(yr.broken.lyShare)} → 올해 ${sharePct(yr.broken.share)}` : ""})`
        : `${yr.year}년 누계 작년 같은 기간보다 ${pctText(yr.chg)}`,
    );
  const bm = months.filter((x) => x.broken);
  if (bm.length)
    out.push(
      `${bm.map((x) => `${String(x.month.slice(2, 4))}년 ${Number(x.month.slice(5, 7))}월`).join(" · ")}은 작년 같은 달과 견주지 않음 — ${[...new Set(bm.map((x) => x.broken!.why))].join(" · ")}`,
    );
  if (box === "키즈입장료") out.push("키즈입장은 입장객 수로 봄 — 2026-03 까지 교환권 방식이라 같은 사람 수라도 금액 뜻이 다름");
  return out;
}

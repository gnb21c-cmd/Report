/* ============================================================
   키즈입장 상세 — 입장객 수 · 작년 같은 날 · 이달 누적 (사장님 2026-12-10)
   ① 금액 상자 옆: 그날 입장객 = 네이버 + 현장 + 이벤트 무료입장 (metrics kidsPeople — 2026-03 까지 교환권 방식 날은 카페에서 쓴 키즈 교환권 장 수, 2026-12-28 사장님)
      · 작년 같은 날 = lySame (날짜가 정해진 날 · 음력 휴일은 날짜 · 이름으로, 그 밖은 364일 전 같은 요일 — 금액 상자 비교 날과 같음, 2026-12-31)
   ② 이달 키즈 입장료 누적 · ③ 이달 입장객 누적 — 올해 1일 ~ 마감일 / 작년 같은 달 1일 ~ 말일을 한 그래프에
      · 작년 같은 달 = 달력 날짜 (이번 달 n일 ↔ 작년 같은 달 n일 — 보고 앱 월간 비교 lyCalendar · monthView 와 같은 규칙)
      · 작년 같은 기간 = 작년 같은 달 1일 ~ 같은 날짜, 자료가 80% 넘게 있을 때만 견줌 (comparable)
   ============================================================ */
import { addDays, daysInMonth, lyCalendar, monthOf, monthStart } from "./dates";
import { comparable, hasData, kidsPeopleHas, type Board, type Metrics } from "./metrics";
import { lySame } from "./lySame";

export interface KidsCumLine {
  /** 올해 날마다 쌓은 값 (1일 ~ 마감일, 그 뒤 null · 이달 자료가 하나도 없으면 모두 null) */
  cur: (number | null)[];
  /** 작년 같은 달 날마다 쌓은 값 (1일 ~ 말일, 그 달에 없는 날 null · 자료가 하나도 없으면 모두 null) */
  ly: (number | null)[];
  /** 1일 ~ 마감일 합 */
  sum: number;
  /** 작년 같은 달 1일 ~ 같은 날짜 합 (자료가 모자라면 null — 견주지 않음) */
  lySum: number | null;
  /** 작년 같은 달 한 달 전체 (자료가 모자라면 null) */
  lyFull: number | null;
}

export interface KidsMonth {
  date: string;
  /** 1 ~ 그 달 말일 */
  days: number[];
  /** 'YYYY-MM' */
  month: string;
  /** 작년 같은 달 'YYYY-MM' */
  lyMonth: string;
  /** 작년 같은 기간의 끝 날 (달력 같은 날짜) */
  lyTo: string;
  /** 그날 입장객 · 작년 같은 날(364일 전) 입장객 (작년 키즈 자료가 없으면 null) */
  day: { people: number; ly: { date: string; people: number | null } };
  /** 키즈 입장료 누적 (원) */
  fee: KidsCumLine;
  /** 입장객 누적 (명) */
  people: KidsCumLine;
}

/** 그날 키즈 자료가 있는지 (키즈 POS 또는 네이버 — 첫 화면 '작년 같은 날'과 같은 기준) */
/** 'YYYY-MM' 의 말일 */
const lastDay = (month: string) => `${month}-${String(daysInMonth(`${month}-01`)).padStart(2, "0")}`;

const kidsHas = (board: Board, d: string) => {
  const r = board.report(d);
  return !!(r?.kids || r?.naver);
};

/** 그 달 날마다 쌓은 선 — upto 일까지 (그 달 말일을 넘는 날 null) */
function cumulate(board: Board, month: string, upto: number, total: number, val: (m: Metrics) => number, has: (d: string, m: Metrics) => boolean): (number | null)[] {
  const last = daysInMonth(`${month}-01`);
  let acc = 0;
  let any = false;
  const out: (number | null)[] = [];
  for (let d = 1; d <= total; d++) {
    if (d > last || d > upto) {
      out.push(null);
      continue;
    }
    const key = `${month}-${String(d).padStart(2, "0")}`;
    const m = board.day(key);
    any = any || has(key, m);
    acc += val(m);
    out.push(acc);
  }
  return any ? out : out.map(() => null);
}

export function kidsMonth(board: Board, date: string): KidsMonth {
  const total = daysInMonth(date);
  const month = monthOf(date);
  const upto = Number(date.slice(8, 10));
  const lyFrom = lyCalendar(monthStart(date));
  const lyMonth = monthOf(lyFrom);
  const lyTo = lyCalendar(date);
  const lyEnd = lastDay(lyMonth);
  const lyDate = lySame(date).date;

  const feeOf = (m: Metrics) => m.box.키즈입장료;
  // 입장료: 보고 앱 월 누계와 같은 기준(카페 · 키즈 · 네이버 중 하나라도) — 대관 입금만 있는 날도 금액은 더함
  const feeHas = (_: string, m: Metrics) => hasData(m) || m.has.naver > 0;
  const peopleHas = (d: string) => kidsPeopleHas(board, d);

  const now = board.range(monthStart(date), date);
  const lyPart = board.range(lyFrom, lyTo);
  const lyAll = board.range(lyFrom, lyEnd);
  const lyKids = (from: string, to: string) => {
    for (let d = from; d <= to; d = addDays(d, 1)) if (kidsHas(board, d)) return true;
    return false;
  };
  // 작년 견줌은 자료가 80% 넘게 있을 때만 (보고 앱 comparable — 빠진 날이 많으면 틀린 비교)
  const okPart = comparable(lyPart) && lyKids(lyFrom, lyTo);
  const okAll = comparable(lyAll) && lyKids(lyFrom, lyEnd);

  const line = (val: (m: Metrics) => number, has: (d: string, m: Metrics) => boolean): KidsCumLine => ({
    cur: cumulate(board, month, upto, total, val, has),
    ly: cumulate(board, lyMonth, total, total, val, has),
    sum: val(now),
    lySum: okPart ? val(lyPart) : null,
    lyFull: okAll ? val(lyAll) : null,
  });

  return {
    date,
    days: Array.from({ length: total }, (_, i) => i + 1),
    month,
    lyMonth,
    lyTo,
    day: { people: board.day(date).kidsPeople, ly: { date: lyDate, people: kidsPeopleHas(board, lyDate) ? board.day(lyDate).kidsPeople : null } },
    fee: line(feeOf, feeHas),
    people: line((m) => m.kidsPeople, peopleHas),
  };
}

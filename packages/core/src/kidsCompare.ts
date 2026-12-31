/* ============================================================
   키즈 입장객 총 수 비교 — 작년 · 올해를 같은 잣대로 (사장님 2026-12-17)
   - 첫 화면 키즈 칸 '작년 같은 날'을 누르면 이 화면 (보고 앱 B · 그룹웨어 오늘 실시간정보 · 영업마감정보)
     예전엔 작년 칸은 총 수인데 올해 칸들은 네이버 · 현장으로 나뉘어 있어, 견주려면 더해 봐야 했음 → 총 수끼리 바로 견줌
   - 입장객 총 수 (metrics kidsPeople — 키즈입장 상세 '입장객' · 첫 화면 '작년 같은 날'과 같은 수, 2026-12-28 사장님)
     · 2026-04-01 부터: 네이버 + 키즈 POS 현장 판매 + 이벤트 무료입장 (한가위 등 — POS 0원 쿠폰과 통합데스크 이벤트 수 중 큰 쪽)
     · 2026-03-31 까지 (교환권 방식 — 2025년 · 2026년 1 ~ 3월): 카페에서 쓴 키즈 교환권 장 수
       = 카페 POS 키즈 교환권 사용액 ÷ 그날 교환권 값 (2025-01 평일 2만원 · 그 밖 3만원). 예전엔 입장 발행(네이버 + 현장 구매) 수였음
   - 일일 = 그날 ↔ 작년 같은 날 (lySame — 날짜가 정해진 날 · 음력 휴일은 날짜 · 이름으로, 그 밖은 364일 전 같은 요일, 2026-12-31)
     월간 = 이달 1일 ~ 그날 ↔ 작년 같은 달 1일 ~ 같은 날짜 (달력)
     누적 = 올해 1월 1일 ~ 그날 ↔ 364일 전 같은 기간
     (보고 앱 비교 규칙 그대로 — 하루 · 올해 누계는 lyDay, 월간은 lyCalendar · dashboard 와 같음)
   - 오늘(마감 전)은 일일만 지금까지 수 · 월간 · 누적은 어제까지 (cumTo — 하루 전체와 견주면 틀린 비교)
   - 작년 견줌은 그 기간 자료가 80% 넘게 있을 때만 (comparable — 빠진 날이 많으면 틀린 비교)
   ============================================================ */
import { addDays, daysInMonth, lyCalendar, lyDay, monthOf, monthStart } from "./dates";
import { comparable, kidsPeopleHas, type Board } from "./metrics";
import { KIDS_SALES_FROM } from "./rules";
import { lySame } from "./lySame";

/** 한 기간의 입장객 */
export interface PeopleSum {
  from: string;
  to: string;
  /** 입장객 총 수 = voucher + naver + walkIn + eventFree */
  people: number;
  /** 2026-04 부터 날의 네이버 · 현장 판매 · 이벤트 무료 (교환권 방식 날은 voucher 에만) */
  naver: number;
  walkIn: number;
  eventFree: number;
  /** 교환권 방식(2026-03 까지) 날의 카페에서 쓴 키즈 교환권 장 수 */
  voucher: number;
  /** 키즈 자료(키즈 POS · 네이버)가 있는 날 수 */
  days: number;
}

/** 올해 · 작년 한 줄 — ok = 작년과 견줄 만큼 자료가 있음 */
export interface PeopleRow {
  now: PeopleSum;
  ly: PeopleSum;
  ok: boolean;
}

export interface KidsCompare {
  date: string;
  /** 월간 · 누적의 끝 날 (오늘 마감 전이면 어제) */
  cumTo: string;
  /** 일일 — 그날 ↔ 작년 같은 날 (lySame) */
  day: PeopleRow;
  /** 월간 — 이달 1일 ~ cumTo ↔ 작년 같은 달 1일 ~ 같은 날짜, lyFull = 작년 그달 전체 */
  month: PeopleRow & { lyFull: PeopleSum; lyFullOk: boolean };
  /** 누적 — 올해 1월 1일 ~ cumTo ↔ 364일 전 같은 기간 */
  year: PeopleRow;
  /** 날마다 (이달 1일 ~ 말일) — 올해는 그날까지, 작년은 같은 요일(364일 전) */
  daily: { days: number[]; cur: (number | null)[]; ly: (number | null)[] };
  /** 달마다 (1 ~ 12월) — 올해는 cumTo 까지, 작년은 같은 달 전체 · 이번 달만 같은 날짜까지 (반 달과 한 달을 견주지 않게) */
  monthly: { cur: (number | null)[]; ly: (number | null)[] };
  /** 한 해 쌓은 수 (1 ~ 12월) — 작년 이번 달 칸은 같은 날짜까지 쌓은 수, 그 뒤 달은 그달 끝까지 */
  cumulative: { cur: (number | null)[]; ly: (number | null)[] };
}

/** 그날 키즈 입장객 자료가 있는지 — 첫 화면 '작년 같은 날'과 같은 기준 (교환권 방식 날은 카페 자료도 있어야) */
export function kidsHasDay(board: Board, d: string): boolean {
  return kidsPeopleHas(board, d);
}

/** 그날 입장객 총 수 (자료가 없으면 null) */
export function kidsPeopleOn(board: Board, d: string): number | null {
  return kidsHasDay(board, d) ? board.day(d).kidsPeople : null;
}

/** 기간 입장객 — from > to 면 빈 기간 */
export function peopleSum(board: Board, from: string, to: string): PeopleSum {
  const s: PeopleSum = { from, to, people: 0, naver: 0, walkIn: 0, eventFree: 0, voucher: 0, days: 0 };
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (!kidsHasDay(board, d)) continue;
    const m = board.day(d);
    s.people += m.kidsPeople;
    if (d < KIDS_SALES_FROM) s.voucher += m.kidsVoucherUsed;
    else {
      s.naver += m.naver;
      s.walkIn += m.walkIn;
      s.eventFree += m.eventFree;
    }
    s.days++;
  }
  return s;
}

/** 'YYYY-MM' 의 말일 */
const lastDay = (month: string) => `${month}-${String(daysInMonth(`${month}-01`)).padStart(2, "0")}`;

/** 작년 견줌 — 자료가 80% 넘게 있고 키즈 자료가 하루라도 (작년 기간이 비면 견주지 않음) */
function okLy(board: Board, ly: PeopleSum): boolean {
  return ly.from <= ly.to && ly.days > 0 && comparable(board.range(ly.from, ly.to));
}

/** 그날 기준 입장객 비교 — cumTo 를 주면 월간 · 누적은 그날까지 (오늘 마감 전이면 어제) */
export function kidsCompare(board: Board, date: string, opts: { cumTo?: string } = {}): KidsCompare {
  const to = opts.cumTo && opts.cumTo < date ? opts.cumTo : date;
  const y = date.slice(0, 4);
  const y0 = `${y}-01-01`;
  const m0 = monthStart(date);

  // 일일
  const lyD = lySame(date).date;
  const dNow = peopleSum(board, date, date);
  const dLy = peopleSum(board, lyD, lyD);

  // 월간 — 끝 날이 이달 1일 앞이면(1일 마감 전) 빈 기간
  const mNow = peopleSum(board, m0, to);
  const lyM0 = lyCalendar(m0);
  const mLy = to < m0 ? peopleSum(board, lyM0, addDays(lyM0, -1)) : peopleSum(board, lyM0, lyCalendar(to));
  const lyFull = peopleSum(board, lyM0, lastDay(monthOf(lyM0)));

  // 누적
  const yNow = peopleSum(board, y0, to);
  const yLy = to < y0 ? peopleSum(board, lyDay(y0), addDays(lyDay(y0), -1)) : peopleSum(board, lyDay(y0), lyDay(to));

  // 날마다 (이달) — 올해는 그날까지, 작년은 n일의 364일 전
  const total = daysInMonth(date);
  const upto = Number(date.slice(8, 10));
  const month = monthOf(date);
  const dayKey = (i: number) => `${month}-${String(i + 1).padStart(2, "0")}`;
  const anyOf = (xs: (number | null)[]) => (xs.some((v) => v != null) ? xs : xs.map(() => null));
  const daily = {
    days: Array.from({ length: total }, (_, i) => i + 1),
    cur: anyOf(Array.from({ length: total }, (_, i) => (i + 1 > upto ? null : kidsPeopleOn(board, dayKey(i))))),
    ly: anyOf(Array.from({ length: total }, (_, i) => kidsPeopleOn(board, lyDay(dayKey(i))))),
  };

  // 달마다 · 쌓은 수 — 올해는 cumTo 의 달까지 (cumTo 가 작년이면 없음)
  // 작년은 같은 달 달력 전체, 다만 이번 달(cumTo 의 달)은 작년 같은 날짜까지 — 올해 반 달 ↔ 작년 한 달 전체로 견주지 않게 (월간 칸과 같은 수)
  const limit = to < y0 ? 0 : Number(to.slice(5, 7));
  const lyY = String(Number(y) - 1);
  const run = (year: string, cumulative: boolean, cur: boolean) => {
    let acc = 0;
    let any = false;
    const out: (number | null)[] = [];
    for (let mo = 1; mo <= 12; mo++) {
      if (cur && mo > limit) {
        out.push(null);
        continue;
      }
      const mm = `${year}-${String(mo).padStart(2, "0")}`;
      const full = peopleSum(board, `${mm}-01`, cur && mo === limit ? to : lastDay(mm));
      // 작년 이번 달 = 1일 ~ 같은 날짜 (그 뒤 달의 쌓은 수는 그달 끝까지 다 더함)
      const shown = !cur && mo === limit ? peopleSum(board, `${mm}-01`, lyCalendar(to)) : full;
      any = any || full.days > 0;
      out.push(cumulative ? acc + shown.people : shown.days ? shown.people : null);
      acc += full.people;
    }
    return any ? out : out.map(() => null);
  };

  return {
    date,
    cumTo: to,
    day: { now: dNow, ly: dLy, ok: dLy.days > 0 },
    month: { now: mNow, ly: mLy, ok: okLy(board, mLy), lyFull, lyFullOk: okLy(board, lyFull) },
    year: { now: yNow, ly: yLy, ok: okLy(board, yLy) },
    daily,
    monthly: { cur: run(y, false, true), ly: run(lyY, false, false) },
    cumulative: { cur: run(y, true, true), ly: run(lyY, true, false) },
  };
}

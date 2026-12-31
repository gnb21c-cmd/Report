/* ============================================================
   보고 앱 B 첫 화면 키즈 칸 — 그룹웨어 '오늘 실시간정보' 아스타나키즈 칸과 같게 (2026-12-01 사장님: 이벤트 무료입장은 이제 없음)
   ① 띠 'YY년 M월 D일 아스타나키즈 (예정) 총 이용자수 N명 (현재 이용완료 n명)'
   ② 네이버 판매 = 이용완료 + 입장 전  ③ 네이버 신규예약(입장 전 포함)  ④ 현장 판매  ⑤ 작년 같은 날(364일 전 · 같은 요일) · 작년 그달 합계
     (입장객 비교 화면과 같은 수 — 2026-03 까지는 카페에서 쓴 키즈 교환권 장 수, 2026-12-28 사장님)
   - 입장 전(오늘 네이버 확정 예약)은 통합데스크 1분 현황(deskLive/now)으로: 지금 네이버 전체(이용완료 + 확정) − 보고 앱 이용완료(15분 수집)
     → 15분 칸 사이에 들어온 손님도 빠지지 않음 · 현황이 20분 넘게 안 오면 모름(입장한 것만)
   - 그룹웨어는 자기 15분 수집의 확정 칸을 씀 (그 숫자는 보고 클라우드에 안 올라옴)
   ============================================================ */
import { addDays, dayRange } from "./dates";
import { kidsPeopleHas, kidsTickets, type Board } from "./metrics";
import { lySame } from "./lySame";

/** 작년 같은 날 = 364일 전 (같은 주 · 같은 요일) */
/** 예전 하루 비교 간격 (364일) — 지금 하루 비교는 lySame (2026-12-31), 남겨 둠 */
export const LY_DAYS = 364;
/** 통합데스크 현황이 이만큼(분) 넘게 안 오면 입장 전 수를 모름 */
export const DESK_PENDING_MAX_MIN = 20;

/** 통합데스크 현황에서 쓰는 네이버 숫자만 (이름 · 전화 없이) */
export interface DeskNaverNow {
  day: string;
  /** 통합데스크 시각 "YYYY-MM-DD HH:MM:SS" */
  at: string;
  done: number;
  conf: number;
}

export interface KidsBand {
  date: string;
  live: boolean;
  /** 지금까지 이용 = 네이버 이용완료 + 현장 + 이벤트 무료 */
  done: number;
  /** 입장 전 오늘 예약 (오늘만 · 모르면 null) */
  pending: number | null;
  /** 예정 총 이용자수 = done + pending */
  planned: number;
  naverDone: number;
  /** 신규 (입장 전 포함 · 모르면 null) */
  newV: number | null;
  walkIn: number;
  eventFree: number;
  ly: { date: string; people: number | null; month: string; monthPeople: number | null };
}

/** 작년 같은 날 · 작년 그달 입장객 — 입장객 비교 화면과 같은 수 (metrics kidsPeople — 2026-03 까지는 카페에서 쓴 키즈 교환권 장 수, 2026-12-28 사장님) */
const kidsDay = (board: Board, d: string) => (kidsPeopleHas(board, d) ? board.day(d).kidsPeople : null);

/** 입장 전 오늘 예약 — 통합데스크 현황(오늘 · 20분 안)의 네이버 이용완료 + 확정 − 보고 앱 이용완료 (모르면 null) */
export function deskPending(
  desk: DeskNaverNow | null | undefined,
  today: string,
  naverDone: number,
  now: Date = new Date(),
): number | null {
  if (!desk || desk.day !== today) return null;
  const t = Date.parse(`${desk.at.replace(" ", "T")}+09:00`);
  if (!Number.isFinite(t) || now.getTime() - t > DESK_PENDING_MAX_MIN * 60_000) return null;
  return Math.max(0, desk.done + desk.conf - naverDone);
}

/** 그날 키즈 칸 — live = 오늘(마감 전) · pending 은 오늘만 */
export function kidsBand(board: Board, date: string, live: boolean, pending: number | null): KidsBand {
  const m = board.day(date);
  const done = kidsTickets(m);
  const p = live ? pending : 0;
  const lyDate = lySame(date).date;
  const month = lyDate.slice(0, 7);
  let monthPeople: number | null = null;
  for (const d of dayRange(`${month}-01`, addDays(`${month}-01`, 40)).filter((x) => x.startsWith(month))) {
    const n = kidsDay(board, d);
    if (n != null) monthPeople = (monthPeople ?? 0) + n;
  }
  return {
    date,
    live,
    done,
    pending: p,
    planned: done + (p ?? 0),
    naverDone: m.naver,
    newV: m.newKnown ? m.newVisitors : null,
    walkIn: m.walkIn,
    eventFree: m.eventFree,
    ly: { date: lyDate, people: kidsDay(board, lyDate), month, monthPeople },
  };
}

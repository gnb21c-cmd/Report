/* ---------- 하루 비교의 작년 같은 날 (2026-12-31 사장님) ----------
   "364일 비교를 하는게 요일별로 맞기는 한데, 특정일 오늘 같은 날, 그리고 휴일도, 요일이 아닌 일자 기준으로 비교되어야 할 때는
   비교 의미가 없는 수치 차이가 생겨" (12-31(목) 마감일 비교가 작년 1-1(목, 신정)과 견줘짐) → 하루끼리 견주는 곳(마감일 비교 · 키즈 작년 같은 날 ·
   분석 판단)의 작년 날을 이렇게 고름 (빵 계획 breadSpecial.ts specialLastYear 와 같은 생각):
     ① 날짜가 정해진 날(LY_FIXED — 이브 · 성탄 · 12-31 · 1-1 · 삼일절 · 어린이날 · 현충일 · 광복절 · 개천절 · 한글날) → 작년 같은 날짜
     ② 음력 휴일(설날 · 추석 전날 · 당일 · 다음날 · 부처님오신날) → 작년 같은 이름의 날
     ③ 그 밖 → 364일 전(같은 주 · 같은 요일). 그 날이 ①이거나 공휴일 여부 · 쉬는 날 여부가 다르면 한 주 앞뒤(371 · 357일 전) 같은 요일 가운데 맞는 날
     ④ 대체 휴일 등 작년에 같은 이름이 없는 공휴일 → ③ 에서 쉬는 날끼리
   누계(당월 · 올해) · 날마다 선 그래프 · 주 합계는 예전 그대로(달력 날짜 · 364일) — 하루를 옮기면 기간 합이 겹치거나 빠지므로 */
import { addDays, sameDayYearsAgo, weekday } from "./dates";
import { holidayName } from "./rules";

/** 날짜가 정해진 날 — 작년 같은 날짜와 견줌 (월-일) */
export const LY_FIXED: readonly string[] = ["01-01", "03-01", "05-05", "06-06", "08-15", "10-03", "10-09", "12-24", "12-25", "12-31"];
/** 음력 휴일 이름 (holidays.ts 이름에 들어 있는 낱말) */
const LUNAR = /설날|추석|부처님/;

export type LySameWhy = "fixed" | "lunar" | "week" | "shift" | "rest";
export interface LySame {
  /** 견줄 작년 날 */
  date: string;
  why: LySameWhy;
  /** 화면 머리 (예: '작년 같은 날짜' · '작년 설날' · '작년 같은 요일') */
  head: string;
  /** 왜 그 날인지 한 줄 (예: '날짜가 정해진 날 — 작년 같은 날짜와 견줌') */
  note: string;
}

const mmdd = (d: string) => d.slice(5);
const restLike = (d: string) => {
  const w = weekday(d);
  return w === 0 || w === 6 || !!holidayName(d);
};
const names = (d: string) => (holidayName(d) || "").split(";").map((s) => s.trim()).filter(Boolean);

/** 하루 비교의 작년 같은 날 (위 설명) */
export function lySame(date: string): LySame {
  const m = mmdd(date);
  const sameDate = sameDayYearsAgo(date, 1);
  if (LY_FIXED.includes(m) && m !== "02-29")
    return { date: sameDate, why: "fixed", head: "작년 같은 날짜", note: "날짜가 정해진 날 — 작년 같은 날짜와 견줌" };
  const mine = names(date);
  const lunar = mine.filter((n) => LUNAR.test(n) && !/대체/.test(n));
  if (lunar.length) {
    for (let k = -45; k <= 45; k++) {
      const x = addDays(sameDate, k);
      if (names(x).some((n) => lunar.includes(n))) return { date: x, why: "lunar", head: `작년 ${lunar[0]}`, note: "음력 휴일 — 작년 같은 이름의 날과 견줌" };
    }
  }
  const ok = (c: string, strictHoliday: boolean) =>
    !LY_FIXED.includes(mmdd(c)) && restLike(c) === restLike(date) && (!strictHoliday || !!holidayName(c) === mine.length > 0);
  const week = addDays(date, -364);
  for (const strict of [true, false]) {
    // 364일 전 → 작년 같은 날짜(요일은 달라도 쉬는 날 · 일하는 날이 같으면 — 12-30 ↔ 작년 12-30) → 한 주 앞뒤 같은 요일
    for (const c of [week, sameDate, addDays(date, -371), addDays(date, -357)]) {
      if (!ok(c, strict)) continue;
      if (c === week) return { date: c, why: "week", head: "작년 같은 요일", note: "364일 전 = 같은 주 · 같은 요일" };
      if (mine.length) return { date: c, why: "rest", head: "작년 쉬는 날", note: "작년엔 같은 이름의 휴일이 없어 가까운 쉬는 날과 견줌" };
      if (c === sameDate) return { date: c, why: "shift", head: "작년 같은 날짜", note: "작년 그 주 같은 요일이 공휴일 · 날짜가 정해진 날이라 같은 날짜와 견줌" };
      return { date: c, why: "shift", head: "작년 같은 요일", note: "한 주 옮김 — 작년 그 주 같은 요일이 공휴일 · 날짜가 정해진 날이라" };
    }
  }
  return { date: week, why: "week", head: "작년 같은 요일", note: "364일 전 = 같은 주 · 같은 요일" };
}

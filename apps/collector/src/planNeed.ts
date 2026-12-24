/* 예약 실행이 할 일이 있나 — 없으면 보고 · 날씨 전부를 읽지 않고 끝 (2026-12-24 클라우드 무료 읽기 한도 '할당량 초과')
   목요일엔 예약이 다섯 번 + 매일 두 번(14:35 · 15:20) 도는데, 예전엔 할 일이 없어도 매번 보고 · 날씨 모음 전부(수천 문서)를 먼저 읽었음
   할 일 = plan.ts 가 실제로 쓰는 것과 같음:
   - 목요일: 다음 주 월요일 주간안이 오늘 센 것이 아님 · 또는 기온 기다림 날 가운데 예보가 나왔고 아직 잠정 확정 전인 날이 있음
   - 매일(주간 계산 PLAN_MODE=week 가 아닐 때): 3일 뒤에 주간안이 있고 최종안을 오늘 아직 안 셈
   읽는 것은 계획 · 확정 문서 몇 개뿐 */
import { addDays, BINARY_FROM, FINAL_LEAD, weekDates, weekday, WEEK_PLAN_WEEKDAY, type OrderDoc, type PlanDoc } from "@report/core";

export interface NeedIO {
  plan: (d: string) => Promise<PlanDoc | null>;
  order: (d: string) => Promise<OrderDoc | null>;
  /** 기상청 중기 기온예보가 나온 날 (기온 기다림 날이 있을 때만 부름) */
  temps: () => Promise<Readonly<Record<string, unknown>>>;
}

export async function planNeed(io: NeedIO, today: string, weekOnly: boolean): Promise<{ need: boolean; why: string }> {
  if (weekday(today) === WEEK_PLAN_WEEKDAY) {
    const monday = addDays(today, 4);
    if ((await io.plan(monday))?.week?.madeOn !== today) return { need: true, why: "주간 잠정안" };
    if (monday >= BINARY_FROM) {
      const wait: string[] = [];
      for (const d of weekDates(today)) if ((await io.plan(d))?.week?.temp?.pending) wait.push(d);
      if (wait.length) {
        const temps = await io.temps();
        for (const d of wait) {
          if (!temps[d]) continue;
          if (Object.keys((await io.order(d))?.provisional || {}).length) continue;
          return { need: true, why: "기온 채움" };
        }
      }
    }
  }
  if (weekOnly) return { need: false, why: "주간 잠정안 이미 셈" };
  const target = addDays(today, FINAL_LEAD);
  const doc = await io.plan(target);
  if (doc?.week && doc.final?.madeOn !== today) return { need: true, why: "최종안" };
  return { need: false, why: doc?.week ? "최종안 오늘 이미 셈" : "3일 뒤 주간안 없음" };
}

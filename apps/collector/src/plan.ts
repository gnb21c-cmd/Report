/* ============================================================
   작업지시 계획 — GitHub 가 클라우드의 실적 · 날씨 · 설정으로 셈 (packages/core/src/bakery.ts)
   - 목요일 새벽(00:47 ~ 05:17 여러 번, PLAN_MODE=week): 다음 주 월 ~ 일 주간 잠정안 → plans/{날짜}.week
     매니저 앱에는 아침 6시부터 보임(weekPlanOpen) · 목요일 18시 전에 잠정 확정
     수요일 확정 실적은 아직 없어(09:12 수집) 수요일 밤 마지막 마감 전 카페 숫자(live/{수요일}, withLiveCafe)로 셈 — 없으면 화요일까지
   - 매일 15시: 3일 뒤 최종안 → plans/{날짜}.final (주간 잠정안이 있는 날만, 잠정 확정 수량 ±10% 안 · 매니저가 그날 18시 전에 최종 확정)
     그날 기상청 예보가 비(비 · 강우)인 주말은 예정 수량 × 토 125% · 일 120% (2026-10-18 사장님, core bakery.ts rainUpOf) — 2026-10-21 부터 홀드(RAIN_WEEKEND_HOLD, 생산 늘림 결과를 보고 다시 정함)
     목요일 15시에는 주간 잠정안을 다시 세지 않음(매니저가 확정하는 중에 숫자가 바뀌지 않게) — 새벽 계산이 빠졌을 때만 그때 만듦
   - 같은 요일 결과로 ±1 (2026-10-12 사장님 규칙, core bakery.ts nextSteps): 날짜마다 앞선 같은 요일(평일에 낀 공휴일은 공휴일끼리) 계획의 칸 +
     그날 결과(매진 목표 20:40 — 그 전에 다 팔림 +1 · 그 뒤 다 팔림 그대로 · 폐기 −1, 2026-10-16 · 10-26 계획부터, 그 전은 할인 없이 매진 +1 · 할인 있으며 매진 그대로)를 손님 예측 위에 더함. 최종안(3일 전)에는 7일 전 결과가 늘 들어옴
   공개 저장소라 기록에는 날짜 · 빵 종류 수만 (수량 · 손님 수 없음)
   - 규칙이 바뀌었을 때(2026-10-16 매진 목표 20:40) 이미 센 주간 잠정안에 같은 요일 칸만 다시: PLAN_RESTEP=1 · PLAN_TODAY = 그 주간안을 센 목요일
     예측(base) · 매니저 잠정 확정 · 있던 최종안은 그대로 (최종안은 3일 전에 잠정 확정 ±10% 안에서 새 칸을 씀)
   - 11-09 계획부터(11-05 목 발표 주간안부터, 2026-10-27 사장님 · 10-29 에 한 주 미룸 · core breadTrend.ts): 같은 요일 추세 — 지난 4주 같은 요일 실적 ÷ 작년 '오늘' 앞뒤 4주 추세선
     생산 늘림 · 비 예보 주말 · 같은 요일 칸(매진 20:40) 없음 · 평일 300 ~ 320 은 남김 · 판매 4주가 안 된 새 빵은 매니저 기입(계획 0 개)
     최종안(3일 전)은 다시 세지 않음 — 매니저 잠정 확정(없으면 주간안) 수량 그대로 + 그날 예보 기온 급변이면 신뢰도 낮음
   - 팥앙금샌드는 10-29 ~ 11-01 최종안만 평일 12 · 휴일 16 으로 정해 둠 (core bakery.ts FIXED_QTY) — 11-02 주간안부터는 판매로 예측
   - 팥앙금샌드 4개 단위를 정한 날(2026-10-25) — 지금 나가 있는 계획 · 확정에 올림만: PLAN_UNIT_FIX=1 (내일 ~ 8일 뒤, 그 빵만 · 다른 빵 · 합계 범위 그대로)
     매니저가 계획 수량 그대로 확정했으면 올림, 매니저가 고친 수량이면 그대로 (core roundUnitOrder)
   PLAN_TODAY=YYYY-MM-DD 로 날을 정해 시험할 수 있음 · PLAN_DRY=1 이면 쓰지 않음
   ============================================================ */
import { addDays, applySettings, asOrder, asPlan, BINARY_FROM, Board, withTemp, BREAD_PLUS, hitReport, hitWeekDays, type HitReport, BREAD_SET, breadVerdictOf, compareDay, dayRange, DEFAULT_MODE, FINAL_LEAD, slowBreads, SLOW_DAYS, TREND_FROM, verdictOf, type DayCompare, type PlanModeNote, floorCopy, finalDay, isSpecialDay, specialStep, type OrderLine, withLiveCafe, learnWeather, makeFinal, makeWeek, nextSteps, nowKst, restep, reround, roundUnitOnly, roundUnitOrder, sameGroupBefore, weekDates, weekday, WEEK_PLAN_WEEKDAY, type OrderDoc, type PlanDoc } from "@report/core";
import { midTemps } from "./midTemp";
import { planNeed } from "./planNeed";
import { fbLogin, readFloorKey, readLive, readOrder, readPlan, writeFloor, writeOrders, writePlans } from "./firebase";
import { readAll } from "./reports";

const env = (k: string) => process.env[k] || "";
const parse = (j: string | undefined) => (j ? JSON.parse(j) : null);

async function main() {
  const cfg = { apiKey: env("FIREBASE_API_KEY"), projectId: env("FIREBASE_PROJECT_ID"), board: env("REPORT_BOARD_KEY") };
  // 예약 실행이면 할 일부터 봄 — 없으면 보고 · 날씨 전부를 읽지 않고 끝 (2026-12-24 클라우드 무료 읽기 한도, planNeed.ts). 손 실행은 늘 전부
  if (env("GITHUB_EVENT_NAME") === "schedule" && !env("PLAN_TODAY")) {
    const day = nowKst().date;
    const fb0 = await fbLogin({ ...cfg, email: env("WEATHER_EMAIL"), password: env("WEATHER_PASSWORD") });
    const n = await planNeed(
      { plan: async (d) => asPlan(parse(await readPlan(fb0, d))), order: async (d) => asOrder(parse(await readOrder(fb0, d))), temps: () => midTemps(day, nowKst().time) },
      day,
      env("PLAN_MODE") === "week",
    );
    if (!n.need) {
      console.log(`${day} · 할 일 없음 (${n.why}) — 전체 자료를 읽지 않고 끝`);
      return;
    }
    console.log(`${day} · 할 일: ${n.why}`);
  }
  const { reports, weather, settings } = await readAll(cfg);
  applySettings(settings);
  const board = new Board(reports);
  const today = env("PLAN_TODAY") || nowKst().date;
  // 쓸 수 있는 실적은 어제까지 (오늘 아침 09:10 자동 수집)
  const asOf = [board.latest() || addDays(today, -1), addDays(today, -1)].sort()[0];
  const learned = learnWeather(board, weather, "2025-01-01", asOf);
  const fb = await fbLogin({ ...cfg, email: env("WEATHER_EMAIL"), password: env("WEATHER_PASSWORD") });

  console.log(`${today} · 실적 ${asOf} 까지`);

  // 같은 요일 결과로 ±1 — 그 날보다 앞선 같은 요일 중 계획이 있는 가장 가까운 날(문 닫은 날 · 작업지시 전은 건너뜀)의 칸 + 그날 결과
  const prevDocs = new Map<string, { plan: PlanDoc | null; order: OrderDoc | null }>();
  const docsOf = async (d: string) => {
    let x = prevDocs.get(d);
    if (!x) {
      const plan = asPlan(parse(await readPlan(fb, d)));
      x = { plan, order: plan ? asOrder(parse(await readOrder(fb, d))) : null };
      prevDocs.set(d, x);
    }
    return x;
  };
  const stepsFor = async (date: string, b: Board, a: string): Promise<Record<string, number>> => {
    // 11-09 계획부터는 같은 요일 칸을 쓰지 않음 (같은 요일 추세, 2026-10-27)
    if (date >= TREND_FROM) return {};
    for (const p of sameGroupBefore(date, 8)) {
      const x = await docsOf(p);
      if (!x.plan?.final && !x.plan?.week) continue;
      const st = nextSteps(b, a, { date: p, ...x });
      const v = Object.values(st);
      console.log(`같은 요일 ±1: ${date} ← ${p}${p <= a && b.report(p)?.cafe ? "" : " (그날 실적 전 · 칸만 이어 감)"} · 올림 ${v.filter((k) => k > 0).length}종 · 내림 ${v.filter((k) => k < 0).length}종`);
      return st;
    }
    console.log(`같은 요일 ±1: ${date} — 앞선 같은 요일 계획이 없어 예측 그대로`);
    return {};
  };

  const out = new Map<string, PlanDoc>();
  const load = async (d: string): Promise<PlanDoc> => out.get(d) || asPlan(parse(await readPlan(fb, d))) || { v: 2, date: d };

  // 규칙이 바뀌었을 때 — 이미 센 주간 잠정안에 같은 요일 칸만 다시 (그 주간안을 셀 때 쓴 실적 날까지로)
  if (env("PLAN_RESTEP") === "1") {
    if (weekday(today) !== WEEK_PLAN_WEEKDAY) throw new Error("칸 다시(PLAN_RESTEP)는 주간안을 센 목요일 날짜로 (PLAN_TODAY)");
    for (const d of weekDates(today)) {
      const doc = await load(d);
      if (!doc.week) {
        console.log(`칸 다시: ${d} — 주간 잠정안이 없어 건너뜀`);
        continue;
      }
      const week = restep(doc.week, await stepsFor(d, board, doc.week.asOf));
      const changed = week.items.filter((it, i) => it.qty !== doc.week!.items[i].qty);
      console.log(`칸 다시: ${d} · 바뀐 빵 ${changed.length}종 (늘림 ${changed.filter((it) => it.qty > doc.week!.items.find((x) => x.name === it.name)!.qty).length}종)`);
      if (changed.length) out.set(d, { ...doc, week });
    }
    await save(out);
    return;
  }

  // 특별한 날 다시 발표 (2026-12-21 사장님 — "같은 평일로 계산하면 안 되는 거였지 · 24일부터 다시 조정해 발표 수정"):
  //   내일 ~ 8일 뒤 특별한 날(연말 · 연초 · 평일 공휴일, breadSpecial.ts) 가운데 주간안이 있는 날 → 특별한 날 계획을 지금 실적으로 새로 세어 주간안(발표)을 바꾸고,
  //   매니저 잠정 확정은 빵마다 큰 쪽으로 올림 · 없던 빵은 넣음('특별한 날 다시 발표(자동)' — 예전 계획 기준이라), 최종 확정은 그대로. 3일 전이 지났거나 최종안이 있으면 최종안도 새로
  //   공개 기록에는 날짜 · 빵 종류 수만
  if (env("PLAN_SPECIAL") === "1") {
    const at = new Date().toISOString();
    const BY = "특별한 날 다시 발표(자동)";
    const orders: { date: string; json: string }[] = [];
    for (const d of dayRange(addDays(today, 1), addDays(today, 8))) {
      if (!isSpecialDay(d)) continue;
      const doc = await load(d);
      if (!doc.week) {
        console.log(`특별한 날 다시: ${d} — 주간 잠정안이 없어 건너뜀 (목요일 주간안 때 특별한 날 규칙으로 셈)`);
        continue;
      }
      const sp = specialStep(board, weather, learned, today, asOf, d, at);
      if (!sp) {
        console.log(`특별한 날 다시: ${d} — 작년 같은 때 자료가 없어 그대로`);
        continue;
      }
      sp.special = { ...sp.special!, prevTotal: doc.week.total };
      const order = asOrder(parse(await readOrder(fb, d)));
      let raised = 0;
      let next = order;
      if (order) {
        const prov: Record<string, OrderLine> = { ...order.provisional };
        // 잠정 확정에 없던 빵(예전 규칙에서 빠진 빵 — 25일 옥수수찰빵 · 명란소금빵 · 수수부꾸미)도 새 수량으로 넣음 (매니저 기입 빵은 그대로)
        for (const it of sp.items) {
          const l = prov[it.name];
          if (it.qty > 0 && (!l || it.qty > l.qty)) {
            prov[it.name] = { qty: it.qty, by: BY, at };
            raised++;
          }
        }
        if (raised) next = { ...order, provisional: prov };
        if (raised) orders.push({ date: d, json: JSON.stringify(next) });
      }
      const fin = doc.final || today >= finalDay(d) ? makeFinal(board, weather, learned, addDays(d, -3), asOf, { ...doc, week: sp }, next ?? null) : null;
      out.set(d, { ...doc, week: sp, ...(fin ? { final: fin } : {}) });
      console.log(`특별한 날 다시: ${d} · 작년 ${sp.special!.ly} 견줌 · 빵 ${sp.items.length}종 · 잠정 확정 올림 · 넣음 ${raised}종${fin ? " · 최종안도 새로" : ""}`);
    }
    // 확정 수량을 먼저 써야 현장 태블릿 복사본(save)에 올린 수량이 들어감
    if (env("PLAN_DRY") !== "1" && orders.length) {
      await writeOrders(fb, orders);
      console.log(`잠정 확정 올림 씀: ${orders.length}일`);
    }
    await save(out);
    return;
  }

  // 올림 단위(시나몬롤 10 · 우유모닝빵 2)를 정한 날 — 이미 센 주간 잠정안에 올림 · 평일 합계 범위만 다시 (다른 빵 · 칸 · 예측은 그대로, 2026-10-22)
  //   매니저가 이미 잠정 확정한 수량(orders)은 그대로 — 최종안(3일 전) 때 올림이 들어감
  if (env("PLAN_REROUND") === "1") {
    if (weekday(today) !== WEEK_PLAN_WEEKDAY) throw new Error("올림 다시(PLAN_REROUND)는 주간안을 센 목요일 날짜로 (PLAN_TODAY)");
    for (const d of weekDates(today)) {
      const doc = await load(d);
      if (!doc.week) {
        console.log(`올림 다시: ${d} — 주간 잠정안이 없어 건너뜀`);
        continue;
      }
      const week = reround(doc.week, d);
      const changed = week.items.filter((it, i) => it.qty !== doc.week!.items[i].qty).length;
      console.log(`올림 다시: ${d} · 바뀐 빵 ${changed}종 · 합계 ${doc.week.total === week.total ? "그대로" : "바뀜"}${week.band ? ` (범위 ${week.band[0]} ~ ${week.band[1]} 안)` : ""}`);
      if (changed) out.set(d, { ...doc, week });
    }
    await save(out);
    return;
  }

  // 팥앙금샌드 4개 단위(2026-10-25) — 지금 나가 있는 계획 · 확정에 올림만 (그 빵만). 오늘은 아침 6시에 생산을 시작해 그대로, 내일 ~ 8일 뒤
  if (env("PLAN_UNIT_FIX") === "1") {
    const at = new Date().toISOString();
    const orders: { date: string; json: string }[] = [];
    for (const d of dayRange(addDays(today, 1), addDays(today, 8))) {
      const doc = asPlan(parse(await readPlan(fb, d)));
      if (!doc) continue;
      const order = asOrder(parse(await readOrder(fb, d)));
      // 확정 수량은 올리기 전 계획과 견줌 (계획 수량 그대로 확정했는지)
      const o = order ? roundUnitOrder(order, doc, "4개 단위 올림(자동)", at) : null;
      const week = doc.week ? roundUnitOnly(doc.week, d) : undefined;
      const fin = doc.final ? roundUnitOnly(doc.final, d) : undefined;
      const planChanged = week !== doc.week || fin !== doc.final;
      console.log(`올림 단위: ${d} · 계획 ${planChanged ? "올림" : "그대로"} · 확정 올림 ${o?.changed.length ?? 0}종${o?.kept.length ? ` · 매니저가 고친 수량이라 그대로 ${o.kept.length}종` : ""}`);
      if (o?.changed.length) orders.push({ date: d, json: JSON.stringify(o.order) });
      if (planChanged || o?.changed.length) out.set(d, { ...doc, ...(week ? { week } : {}), ...(fin ? { final: fin } : {}) });
    }
    // 확정 수량을 먼저 써야 현장 태블릿 복사본(save)에 올린 수량이 들어감
    if (env("PLAN_DRY") !== "1" && orders.length) {
      await writeOrders(fb, orders);
      console.log(`확정 수량 씀: ${orders.length}일`);
    }
    await save(out);
    return;
  }

  // 목요일 — 다음 주 주간 잠정안 (있던 최종안은 그대로). 새벽(week)에 셈, 오늘 이미 셌으면 다시 세지 않음
  const weekOnly = env("PLAN_MODE") === "week";
  if (weekday(today) === WEEK_PLAN_WEEKDAY) {
    const monday = addDays(today, 4);
    // PLAN_REWEEK — 규칙이 바뀌어 오늘 센 주간안을 다시 셈 (손 실행 '주간 잠정안 다시', 2026-11-05 하루 목표 · 줄이는 빵)
    //   매니저 잠정 확정(orders)은 그대로 — 계획 수량만 새로
    const reweek = env("PLAN_REWEEK") === "1";
    const already = !reweek && (await load(monday)).week?.madeOn === today;
    if (already) {
      console.log("주간 잠정안: 오늘 이미 셈 — 그대로 둠");
      // 기온 미세 조정 채움 (2026-11-10 사장님) — 새벽 계산 땐 수요일 18시 중기예보라 다음 주 일요일 기온이 없음
      //   → 목요일 낮 계산(06:41 · 14:35 · 15:20)이 목요일 06시 발표로 채움. 매니저가 그날을 잠정 확정하기 전일 때만
      if (monday >= BINARY_FROM) {
        const wait: string[] = [];
        for (const d of weekDates(today)) if ((await load(d)).week?.temp?.pending) wait.push(d);
        if (wait.length) {
          const temps = await midTemps(today, nowKst().time);
          for (const d of wait) {
            if (!temps[d]) {
              console.log(`기온 채움: ${d} — 예보가 아직 없음`);
              continue;
            }
            if (Object.keys((await docsOf(d)).order?.provisional || {}).length) {
              console.log(`기온 채움: ${d} — 이미 잠정 확정한 날이라 그대로`);
              continue;
            }
            const doc = await load(d);
            const week = withTemp(doc.week!, d, temps[d]);
            out.set(d, { ...doc, week });
            console.log(`기온 채움: ${d} · ${week.temp?.up ? "110%" : "조정 없음"}`);
          }
        }
      }
    } else {
      // 수요일(어제) 확정 카페가 아직 없으면(새벽 — 확정 수집은 09:12) 밤 마지막 마감 전 카페 숫자로 셈 (withLiveCafe, 클라우드 live/{어제})
      // 없거나 검사에 걸리면 화요일까지로. 날씨 배움 · 보정 배수는 확정 자료로
      const yesterday = addDays(today, -1);
      let wBoard = board;
      let wAsOf = asOf;
      if (!board.report(yesterday)?.cafe) {
        const w = withLiveCafe(reports, await readLive(fb, yesterday), yesterday);
        if (w.at) {
          wBoard = new Board(w.reports);
          wAsOf = yesterday;
          console.log(`어제 카페: 마감 전 숫자(${new Date(Date.parse(w.at) + 9 * 3600e3).toISOString().slice(11, 16)} 기준)로 셈`);
        } else console.log("어제 카페: 마감 전 숫자가 없어 그 전날까지로 셈");
      }
      const steps: Record<string, Record<string, number>> = {};
      for (const d of weekDates(today)) steps[d] = await stepsFor(d, wBoard, wAsOf);
      // 할인 · 폐기 많은 빵 (11-09 계획부터 — 지난 28일 (할인 + 폐기) ÷ (생산 − 생산실패) 25% 이상 → 추세 × 0.9, 2026-11-05 사장님)
      // 11-16 계획부터는 반반 규칙 — 할인 많은 빵 줄이기 · 두 계획 견주기는 그만 (2026-11-10 사장님 '가', breadBinary.ts)
      const binary = monday >= BINARY_FROM;
      let slow: Set<string> | undefined;
      if (monday >= TREND_FROM && !binary) {
        const docs = new Map<string, { plan: PlanDoc | null; order: OrderDoc | null }>();
        for (const d of dayRange(addDays(wAsOf, -(SLOW_DAYS - 1)), wAsOf)) docs.set(d, await docsOf(d));
        slow = slowBreads(wBoard, wAsOf, (d) => docs.get(d));
        console.log(`할인 · 폐기 많은 빵: ${slow.size}종 (지난 ${SLOW_DAYS}일)`);
      }
      // 두 가지 계획 견주기 (2026-11-05 사장님) — 지난 7일 가 추세 · 나 조정 계획을 판매 실적과 견줘 다음 주에 쓸 쪽을 정함
      //   평일 · 휴일 따로 (견준 날이 없으면 지난 주에 쓴 그대로 — 처음은 조정), 빵별 조정 빵은 빵마다
      let mode: PlanModeNote | undefined;
      if (monday >= TREND_FROM && !binary) {
        const cmp: DayCompare[] = [];
        for (const d of dayRange(addDays(wAsOf, -6), wAsOf)) {
          const x = await docsOf(d);
          const c = compareDay(wBoard, d, x.plan, x.order, wAsOf);
          if (c) cmp.push(c);
        }
        const prev = (await load(addDays(monday, -7))).week?.mode ?? DEFAULT_MODE;
        const vW = verdictOf(cmp.filter((c) => c.kind === "평일"));
        const vH = verdictOf(cmp.filter((c) => c.kind === "휴일"));
        const drop = Object.keys({ ...BREAD_PLUS, ...BREAD_SET }).filter((n) => {
          const v = breadVerdictOf(cmp, n);
          return v ? v.mode === "추세" : (prev.drop || []).includes(n);
        });
        const note = (k: string, v: ReturnType<typeof verdictOf>) => (v ? `${k} 가 추세 ${v.errTrend} · 나 조정 ${v.errTuned} (${v.days.length}일)` : `${k} 견준 날 없음 — 지난 주 그대로`);
        mode = { 평일: vW?.mode ?? prev.평일, 휴일: vH?.mode ?? prev.휴일, ...(drop.length ? { drop } : {}), why: `${note("평일", vW)} · ${note("휴일", vH)}` };
        // 공개 기록에는 쓴 쪽 · 견준 날 수만
        console.log(`두 계획 견주기: 평일 ${mode.평일} (${vW?.days.length ?? 0}일) · 휴일 ${mode.휴일} (${vH?.days.length ?? 0}일) · 빵별 조정 뺀 빵 ${drop.length}종`);
      }
      // 발표 적중률 (반반 규칙부터) — 지난주 목 ~ 일(2주 전 발표) + 이번 주 월 ~ 수(1주 전 발표)의 발표 수량 대 판매 수요 → 다음 주 월요일 문서에
      let hit: HitReport | null = null;
      if (binary) {
        const plans = new Map<string, PlanDoc | null>();
        for (const d of hitWeekDays(today)) plans.set(d, (await docsOf(d)).plan);
        hit = hitReport(wBoard, today, (d) => plans.get(d));
        // 공개 기록에는 % · 날 수만
        console.log(hit ? `발표 적중률: ${hit.rate == null ? "—" : `${Math.round(hit.rate * 1000) / 10}%`} (${hit.days.length}일)` : "발표 적중률: 견줄 날 없음");
      }
      // 기온 미세 조정 (반반 규칙부터, 2026-11-10 사장님) — 기상청 중기 기온예보로 다음 주 그날 최고 28도 이상 · 15도 이하면 × 110%
      const temps = binary ? await midTemps(today, nowKst().time) : undefined;
      const made = makeWeek(wBoard, weather, learned, today, wAsOf, steps, slow, mode, temps);
      if (binary) {
        const t = made.map((w) => w.week.temp);
        console.log(`기온 조정: 110% ${t.filter((x) => x?.up).length}일 · 그대로 ${t.filter((x) => x && !x.up && !x.pending).length}일 · 예보 기다림 ${t.filter((x) => x?.pending).length}일`);
      }
      for (const w of made) {
        const doc = await load(w.date);
        out.set(w.date, { ...doc, week: w.week, ...(w.outlook ? { outlook: w.outlook } : {}), ...(w.date === monday && hit ? { hit } : {}) });
      }
      console.log(`주간 잠정안: ${[...out.keys()][0]} ~ ${[...out.keys()].slice(-1)[0]}${reweek ? " (다시 셈)" : weekOnly ? "" : " (새벽 계산이 빠져 지금 만듦)"}`);
    }
  } else if (weekOnly) console.log("주간 잠정안은 목요일만");

  // 매일 15시 — 3일 뒤 최종안 (주간 잠정안이 있는 날만). 새벽 주간 계산 때는 건너뜀
  const target = addDays(today, FINAL_LEAD);
  if (weekOnly) {
    await save(out);
    return;
  }
  const doc = await load(target);
  const fin = doc.week ? makeFinal(board, weather, learned, today, asOf, doc, asOrder(parse(await readOrder(fb, target))), await stepsFor(target, board, asOf)) : null;
  if (fin) {
    out.set(target, { ...doc, final: fin });
    console.log(`최종안: ${target} · 빵 ${fin.items.length}종${fin.rainUp ? ` · 비 예보 주말 — 예정 수량 × ${Math.round(fin.rainUp * 100)}%` : ""}`);
  } else console.log(`최종안: ${target} 은 주간 잠정안이 없어 건너뜀 (작업지시 시작 전)`);

  await save(out);

  async function save(out: Map<string, PlanDoc>) {
    if (env("PLAN_DRY") === "1") {
      console.log(`확인만 — ${out.size}일 (쓰지 않음)`);
      return;
    }
    if (!out.size) return;
    await writePlans(fb, [...out.values()].map((p) => ({ date: p.date, json: JSON.stringify(p) })));
    console.log(`계획 씀: ${out.size}일`);
    // 현장 태블릿 복사본 (수량 · 상태만, 태블릿 열쇠가 있을 때)
    const floor = await readFloorKey(fb);
    if (floor) {
      const days: { date: string; json: string }[] = [];
      for (const p of out.values()) days.push({ date: p.date, json: JSON.stringify(floorCopy(p, asOrder(parse(await readOrder(fb, p.date))))) });
      await writeFloor(fb, floor, days);
      console.log(`현장 태블릿 복사: ${days.length}일`);
    } else console.log("현장 태블릿 키 번호가 아직 없음 (매니저 앱 [태블릿 주소]에서 정함)");
  }
}

main().catch((e) => {
  console.log("멈춤:", String((e as Error).message).replace(/\d{4,}/g, "#").slice(0, 200));
  process.exit(1);
});

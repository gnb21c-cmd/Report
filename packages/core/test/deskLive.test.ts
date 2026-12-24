import { describe, expect, it } from "vitest";
import { applySettings, deskLiveAgeMin, deskLiveStaleMin, DESK_LIVE_STALE_MIN, deskLiveSales, deskLiveSlotNow, deskNaverCheck, kidsOverPaid, NAVER_SLOTS, parseDeskLive, type DayReport, type DeskLive } from "../src";
import sample from "../../../apps/view/src/data/demoDeskLive.json";

/** 통합데스크 체험판(10/5 13:50)에서 만든 글 — 체험판 화면과 같은 것 */
const raw = () => JSON.parse(JSON.stringify(sample));

describe("키즈 실시간 — 통합데스크 현황 글 (2026-10-16 사장님)", () => {
  it("모양이 맞으면 받음 — 네이버 · 오늘 입장 · 열쇠 · 손님(이름 · 전화)", () => {
    const l = parseDeskLive(JSON.stringify(raw()))!;
    expect(l).not.toBeNull();
    expect(l.day).toBe("2026-10-05");
    expect(l.at).toBe("2026-10-05 13:50:00");
    expect([l.naver.done, l.naver.conf, l.naver.left]).toEqual([36, 32, 132]);
    expect(l.naver.slots).toHaveLength(20);
    expect(l.people).toEqual({ naver: 36, walk: 3, total: 39 });
    expect(l.walk.service).toBe(2);
    expect(l.keys.used).toBe(Object.keys(l.keys.map).length);
    expect(l.keys.used + l.keys.free).toBe(45);
    const k1 = l.keys.map[1];
    expect(k1.c).toBe("red");
    const h = l.keys.holders[k1.h];
    expect([h.kind, h.name, h.phone, h.keys]).toEqual(["n", "장시우", "01000000001", [1]]);
    expect(h.over).toBe(15000);
    const s = l.keys.holders[l.keys.map[40].h];
    expect([s.kind, s.of]).toEqual(["s", "6번 오유나님에게 추가 서비스 지급된 열쇠"]);
  });
  it("모양이 틀리면 null (틀린 숫자를 보여 주지 않음)", () => {
    expect(parseDeskLive("{")).toBeNull();
    expect(parseDeskLive(JSON.stringify({ ...raw(), type: "astanakiz-survey" }))).toBeNull();
    expect(parseDeskLive(JSON.stringify({ ...raw(), v: 2 }))).toBeNull();
    expect(parseDeskLive(JSON.stringify({ ...raw(), at: "2026-10-04 23:59:00" }))).toBeNull();
    expect(parseDeskLive(JSON.stringify({ ...raw(), keys: { map: {} } }))).toBeNull();
  });
  it("이상한 칸은 걸러냄 — 열쇠 번호 범위 · 손님 없는 번호 · 음수 · 전화는 숫자만", () => {
    const x = raw();
    x.keys.map["99"] = { c: "in", end: "15:00", h: 0 };
    x.keys.map["44"] = { c: "red", end: "15:00", h: 999 };
    x.keys.holders[0].phone = "010-0000-0001";
    x.people.total = -5;
    const l = parseDeskLive(x)!;
    expect(l.keys.map[99]).toBeUndefined();
    expect(l.keys.map[44]).toBeUndefined();
    expect(l.keys.holders[0].phone).toBe("01000000001");
    expect(l.people.total).toBe(0);
  });
  it("입장료 매출 = 입장권 장수 × 그날 단가 + 결제한 초과요금 (받을 초과요금은 따로)", () => {
    applySettings(null);
    const l = parseDeskLive(raw())!;
    l.over.paid = 10000;
    // 초과요금 결제는 통합데스크 숫자(over.paid)가 아니라 POS '퇴장시간 … 지연' 결제로 (2026-10-25 — 데스크는 POS 결제 없이도 4건 25,000원을 보냄)
    const s = deskLiveSales(l);
    expect(s.kind).toBe("휴일"); // 2026-10-05 대체공휴일
    expect([s.tickets, s.price, s.fee, s.over, s.overCount, s.total]).toEqual([39, 14000, 546000, null, null, 546000]);
    expect(s.due).toBe(l.over.due);
    const p = deskLiveSales(l, { count: 2, amount: 25000 });
    expect([p.over, p.overCount, p.total]).toEqual([25000, 2, 571000]);
    const weekday = parseDeskLive({ ...raw(), day: "2026-10-16", at: "2026-10-16 14:00:00" })!;
    expect(deskLiveSales(weekday).price).toBe(12000);
  });
  it("몇 분 전 — 한국 시간 기준", () => {
    const l = { at: "2026-10-16 14:05:12" } as DeskLive;
    expect(deskLiveAgeMin(l, new Date("2026-10-16T05:05:40Z"))).toBe(0);
    expect(deskLiveAgeMin(l, new Date("2026-10-16T05:09:20Z"))).toBe(4);
  });
  it("지금 칸 — 시작 5분 전부터 그 칸", () => {
    const l = parseDeskLive(raw())!;
    expect(deskLiveSlotNow(l, "13:50")).toBe("13:30");
    expect(deskLiveSlotNow(l, "13:55")).toBe("14:00");
    expect(deskLiveSlotNow(l, "08:00")).toBeNull();
  });
});

describe("초과요금 결제 — POS 기준 (2026-10-25 사장님: 10월 지연 결제는 10-24 세 건뿐인데 데스크는 날마다 4건 25,000원)", () => {
  const kids = (products: [string, string, number, number][]): DayReport =>
    ({ date: "2026-10-24", kids: { products } } as unknown as DayReport);
  it("키즈 POS 의 '퇴장시간 + ○○분 지연' 상품만 — 건수 · 금액", () => {
    const r = kids([
      ["[휴일] 1시간 50분 입장권", "현장결제", 16, 224000],
      ["퇴장시간 + 40~49분 지연", "기타", 1, 20000],
      ["퇴장시간 + 30~39분 지연", "기타", 1, 15000],
      ["퇴장시간 + 10~19분 지연", "기타", 1, 5000],
      ["초코우유", "기타", 3, 6000],
    ]);
    expect(kidsOverPaid(r)).toEqual({ count: 3, amount: 40000 });
  });
  it("지연 상품이 없으면 0건 · 키즈 POS 자료가 없으면 null (모름)", () => {
    expect(kidsOverPaid(kids([["[휴일] 1시간 50분 입장권", "현장결제", 9, 126000]]))).toEqual({ count: 0, amount: 0 });
    expect(kidsOverPaid({ date: "2026-10-25" } as DayReport)).toBeNull();
    expect(kidsOverPaid(undefined)).toBeNull();
  });
});

describe("키즈 실시간 네 칸 (2026-10-27 사장님): 네이버 · 현장입장 · 재방문성공 · 이벤트", () => {
  it("이벤트 입장 수 · 재방문 성공(오늘 · 누적 · 날마다) — 옛 판은 0 · null", () => {
    const l = parseDeskLive(JSON.stringify({ ...raw(), walk: { tickets: 2, extra: 0, service: 0, event: 3 }, revisit: { from: "2026-10-26", today: 2, total: 43, days: { "2026-10-27": 2 } } }))!;
    expect(l.walk.event).toBe(3);
    expect(l.revisit).toEqual({ from: "2026-10-26", today: 2, total: 43, days: { "2026-10-27": 2 } });
    const old = raw();
    delete old.revisit;
    delete old.walk.event;
    const o = parseDeskLive(JSON.stringify(old))!;
    expect([o.walk.event, o.revisit]).toEqual([0, null]);
  });
});

describe("재방문성공을 누르면 — 오늘 재방문 손님 이름 · 며칠 만에 왔는지 (2026-10-29 사장님)", () => {
  const withWho = (who: unknown) => parseDeskLive(JSON.stringify({ ...raw(), revisit: { from: "2026-10-26", today: 2, total: 2, days: {}, who } }))!;
  it("이름 · 앞 방문 날 · 며칠 만에 · 시각 — 최근 손님이 위", () => {
    const day = raw().day as string;
    const l = withWho([
      { name: "김하늘", prev: "2026-09-20", gap: 15, at: "11:05" },
      { name: "박바다", prev: "2026-09-28", at: "14:30" },
    ]);
    expect(l.revisit!.who).toEqual([
      // 며칠 만에가 없으면 앞 방문 날로 셈 (현황 글의 날 − 앞 방문 날)
      { name: "박바다", prev: "2026-09-28", gap: Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse("2026-09-28T00:00:00Z")) / 864e5), at: "14:30" },
      { name: "김하늘", prev: "2026-09-20", gap: 15, at: "11:05" },
    ]);
  });
  it("이상한 줄은 뺌 — 이름이 없거나 전화번호처럼 숫자가 많음 · 날 · 며칠 · 시각이 이상하면 그 칸만 비움", () => {
    const l = withWho([
      { name: "", gap: 3 },
      { name: "010-1234-5678", gap: 3 },
      { name: "이구름", prev: "어제", gap: -2, at: "25:99" },
      "아무거나",
    ]);
    expect(l.revisit!.who).toEqual([{ name: "이구름", prev: null, gap: null, at: null }]);
  });
  it("통합데스크가 아직 안 보내면(옛 판) 없음 · 너무 많으면 100명까지", () => {
    expect(parseDeskLive(JSON.stringify({ ...raw(), revisit: { from: "2026-10-26", today: 0, total: 0, days: {} } }))!.revisit!.who).toBeUndefined();
    const many = Array.from({ length: 150 }, (_, i) => ({ name: `손님${String.fromCharCode(44032 + i)}`, gap: 10 }));
    expect(withWho(many).revisit!.who).toHaveLength(100);
  });
});

describe("통합데스크 네이버 숫자 검사 — 포스 15분 수집보다 확실히 적으면 쓰지 않음 (2026-10-31 사장님)", () => {
  /* 10-31 오후: 통합데스크가 네이버를 다시 불러올 때 시간 칸이 덜 뜬 화면을 읽어 네이버 숫자를 모두 지우고 열쇠 가진 손님만 남겨 보냄
     → 보고 앱 키즈 실시간에 아침 칸 0 · 완료 35 · 미입장 3 (같은 때 포스 16:45 수집은 이용완료 + 입장예정 120장) */
  const day = "2026-10-31";
  const desk = (slots: [number, number][]) =>
    parseDeskLive(
      JSON.stringify({
        ...raw(),
        day,
        at: `${day} 16:40:00`,
        naver: { done: slots.reduce((a, s) => a + s[0], 0), conf: slots.reduce((a, s) => a + s[1], 0), left: 0, test: 0, slots: slots.map(([done, conf], i) => ({ t: NAVER_SLOTS[i], done, conf, left: 0, cap: 10 })), products: [] },
      }),
    )!;
  const pos = (tickets: number[], date = day): DayReport => ({ date, meta: { naver: { by: "자동 수집 (네이버 예약현황, 마감 전 — 이용완료 + 입장예정)", at: "2026-10-31T07:45:24.468Z" } }, naver: { v: 1, date, tickets, newVisitors: tickets.map(() => 0), noNew: true } });
  // 10-31 16:45 포스 수집 (이용완료 + 입장예정)
  const real = [5, 8, 7, 4, 1, 3, 9, 10, 11, 10, 10, 10, 8, 7, 2, 3, 7, 2, 3, 0];
  // 같은 때 통합데스크가 보낸 숫자 — 아침 0 · 열쇠 가진 손님만
  const broken: [number, number][] = [[0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [2, 0], [0, 0], [9, 0], [10, 0], [6, 0], [6, 0], [2, 0], [0, 3], [0, 0], [0, 0], [0, 0], [0, 0]];
  const good: [number, number][] = real.map((n, i) => (i < 13 ? [n, 0] : i === 13 ? [6, 1] : [i === 14 ? 2 : 0, i === 14 ? 0 : n]));

  it("10-31 오후 그대로 — 통합데스크 38장 · 포스 120장 → 쓰지 않고 포스 시간 칸 (19:30 까지 20칸)", () => {
    const c = deskNaverCheck(desk(broken), pos(real));
    expect(c.ok).toBe(false);
    expect([c.desk, c.pos, c.at]).toEqual([38, 120, "2026-10-31T07:45:24.468Z"]);
    expect(c.slots).toHaveLength(20);
    expect(c.slots[0]).toEqual({ t: "10:00", n: 5 });
    expect(c.slots[19]).toEqual({ t: "19:30", n: 0 });
  });

  it("평소 — 같거나 조금 다르면(새 예약 · 취소) 그대로 씀", () => {
    expect(deskNaverCheck(desk(good), pos(real)).ok).toBe(true);
    // 통합데스크가 30분마다 다시 읽어 그 사이 새 예약 7장이 아직 없음
    expect(deskNaverCheck(desk(good), pos(real.map((n, i) => (i === 16 ? n + 7 : n)))).ok).toBe(true);
    // 통합데스크 쪽이 더 많아도(포스 수집 뒤 새 예약) 그대로
    expect(deskNaverCheck(desk(good.map(([d, c], i) => [d, i === 18 ? c + 20 : c])), pos(real)).ok).toBe(true);
  });

  it("손님이 적은 날 — 포스 21장인데 통합데스크 0장이면 쓰지 않음 · 몇 장 차이는 그대로", () => {
    const small = [2, 1, 1, 1, 0, 1, 1, 2, 3, 2, 2, 0, 2, 1, 2, 0, 0, 0, 0, 0];
    expect(deskNaverCheck(desk(small.map(() => [0, 0])), pos(small)).ok).toBe(false);
    expect(deskNaverCheck(desk(small.map((n, i) => [i < 3 ? 0 : n, 0])), pos(small)).ok).toBe(true); // 21 − 17 = 4장
  });

  it("포스 수집이 없거나 다른 날이면 견줄 수 없어 그대로", () => {
    expect(deskNaverCheck(desk(broken), undefined)).toMatchObject({ ok: true, pos: null });
    expect(deskNaverCheck(desk(broken), pos(real, "2026-10-30")).ok).toBe(true);
    expect(deskNaverCheck(desk(broken), { date: day, meta: {} }).ok).toBe(true);
  });
});

describe("통합데스크 소식 없음 기준 — 새벽은 15분 (2026-12-24 클라우드 한도)", () => {
  it("한국 0 ~ 8시는 15분, 그 밖은 3분", () => {
    expect(deskLiveStaleMin(new Date("2026-12-24T15:00:00Z"))).toBe(15); // 한국 00:00
    expect(deskLiveStaleMin(new Date("2026-12-24T22:59:00Z"))).toBe(15); // 한국 07:59
    expect(deskLiveStaleMin(new Date("2026-12-24T23:00:00Z"))).toBe(DESK_LIVE_STALE_MIN); // 한국 08:00
    expect(deskLiveStaleMin(new Date("2026-12-24T14:59:00Z"))).toBe(DESK_LIVE_STALE_MIN); // 한국 23:59
  });
});

import { describe, expect, it } from "vitest";
import { isNaverTicketProduct, NAVER_AUTO_BY, NAVER_SLOTS, naverAutoWritable, naverDiff, naverNewVisitors, naverPartFrom, naverRepeaters, naverSlotIndex, naverTime, type NaverVisit } from "../src";

const slot = (t: string) => NAVER_SLOTS.indexOf(t);

describe("네이버 예약 자동 수집 — 읽은 칸 → A 네이버 칸", () => {
  it("판매입장권은 평일 무제한 · 야간자유 입장 두 상품만", () => {
    expect(isNaverTicketProduct("평일 무제한 / 휴일 1시간 50분 입장권")).toBe(true);
    expect(isNaverTicketProduct("주간 1시간 50분 입장권")).toBe(true); // 2026-12-01 사장님 — 낮 상품 새 이름
    expect(isNaverTicketProduct("주간 1시간50분 입장권")).toBe(true); // 띄어쓰기가 달라도
    expect(isNaverTicketProduct("야간자유 입장권")).toBe(true);
    expect(isNaverTicketProduct("[평일] 단체 입장")).toBe(false);
    expect(isNaverTicketProduct("열쇠분실[미반납]")).toBe(false);
    expect(isNaverTicketProduct("10시 매진 시 추가 입장")).toBe(false);
    expect(isNaverTicketProduct("~26.3.31 1h 평일 무제한")).toBe(false); // 지난 상품
    expect(isNaverTicketProduct("~26.12.31 주간 1시간 50분 입장권")).toBe(false); // 지난 상품 (새 이름도)
  });

  it("시각 글 → HH:MM (오전 · 오후 · 낮 12시)", () => {
    expect(naverTime("오전10:00")).toBe("10:00");
    expect(naverTime("오후6:30")).toBe("18:30");
    expect(naverTime("오후 12:30")).toBe("12:30");
    expect(naverTime("19:00")).toBe("19:00");
    expect(naverTime("1:30")).toBe("13:30"); // 오전 · 오후 없이 보이면 영업시간으로
    expect(naverTime("10:00")).toBe("10:00");
    expect(naverTime("12:30")).toBe("12:30");
    expect(naverTime("회차")).toBeNull();
  });

  it("이용완료 = 판매입장권, '완료 1' = 신규방문자 — 30분 칸에 넣고 다른 상품은 뺌 · 19:30 넘는 회차는 19:30 칸에 더함 (2026-10-29 사장님 — 이벤트 때 20:00 예약)", () => {
    const r = naverPartFrom("2026-10-04", [
      { product: "평일 무제한 / 휴일 1시간 50분 입장권", time: "오전10:00", done: 5, first: 2 },
      { product: "평일 무제한 / 휴일 1시간 50분 입장권", time: "오전10:30", done: 7, first: 1 },
      { product: "야간자유 입장권", time: "오후6:00", done: 8, first: 3 },
      { product: "야간자유 입장권", time: "오후6:30", done: 2, first: 0 },
      { product: "열쇠분실[미반납]", time: "오후10:00", done: 1, first: 1 },
      { product: "평일 무제한 / 휴일 1시간 50분 입장권", time: "오후8:00", done: 1, first: 0 },
    ]);
    expect(r.part.tickets[slot("10:00")]).toBe(5);
    expect(r.part.tickets[slot("10:30")]).toBe(7);
    expect(r.part.tickets[slot("18:00")]).toBe(8);
    expect(r.part.tickets[slot("18:30")]).toBe(2);
    expect(r.part.tickets[slot("19:30")]).toBe(1);
    expect(r.part.tickets.reduce((a, b) => a + b, 0)).toBe(23);
    expect(r.part.newVisitors.reduce((a, b) => a + b, 0)).toBe(6);
    expect(r.part.noNew).toBeUndefined();
    expect(r.skipped).toEqual([]);
    expect(r.folded).toEqual(["20:00"]);
    expect(r.overlap).toEqual([]);
  });

  it("같은 시각에 두 상품이 있으면 더하고 '겹침'으로 알림", () => {
    const r = naverPartFrom("2026-10-04", [
      { product: "평일 무제한", time: "오후6:00", done: 2, first: 1 },
      { product: "야간자유 입장권", time: "오후6:00", done: 3, first: 0 },
    ]);
    expect(r.part.tickets[slot("18:00")]).toBe(5);
    expect(r.overlap).toEqual(["18:00"]);
  });

  it("완료자 목록을 못 읽은 칸이 있으면 신규방문자는 '모름'(noNew)", () => {
    const r = naverPartFrom("2026-10-04", [{ product: "평일 무제한", time: "오전11:00", done: 4, first: null }]);
    expect(r.part.noNew).toBe(true);
  });

  it("사람이 A 에서 넣은 네이버 칸은 덮지 않음", () => {
    expect(naverAutoWritable(null)).toBe(true);
    expect(naverAutoWritable({ by: NAVER_AUTO_BY })).toBe(true);
    expect(naverAutoWritable({ by: "송" })).toBe(false);
  });

  it("손으로 넣은 값과 견주기 — 다른 칸의 시각만", () => {
    const a = naverPartFrom("d", [{ product: "평일 무제한", time: "오전10:00", done: 5, first: 2 }]).part;
    const b = naverPartFrom("d", [{ product: "평일 무제한", time: "오전10:00", done: 4, first: 2 }]).part;
    expect(naverDiff(a, b)).toEqual({ tickets: ["10:00"], newVisitors: [] });
    expect(naverDiff(a, a)).toEqual({ tickets: [], newVisitors: [] });
  });

  describe("신규방문자 — 어제 목록에 나온 횟수가 그 손님의 '완료 N' 과 같으면 처음 온 손님", () => {
    const P = "평일 무제한 / 휴일 1시간 50분 입장권";
    const v = (time: string, who: string, n: number, id: string, product = P): NaverVisit => ({ time, product, who, n, id });

    it("한 번에 3장 = 목록 1줄 · 완료 1 → 신규 1명", () => {
      const r = naverNewVisitors([v("오전10:00", "a", 1, "1")]);
      expect(r.bySlot[slot("10:00")]).toBe(1);
      expect(r.people).toBe(1);
    });

    it("1장씩 3번 = 목록 3줄 · 모두 완료 3 → 신규 1명, 처음 들어온 칸에", () => {
      const r = naverNewVisitors([v("오전11:00", "b", 3, "2"), v("오전10:30", "b", 3, "3"), v("오전11:00", "b", 3, "4")]);
      expect(r.bySlot[slot("10:30")]).toBe(1);
      expect(r.bySlot.reduce((a, b) => a + b, 0)).toBe(1);
    });

    it("전에 온 적 있는 손님 (어제 1줄인데 완료 2) → 신규 아님", () => {
      const r = naverNewVisitors([v("오전10:00", "c", 2, "5")]);
      expect(r.bySlot.reduce((a, b) => a + b, 0)).toBe(0);
    });

    it("같은 예약이 두 번 읽혀도 한 줄로 (예약번호)", () => {
      const r = naverNewVisitors([v("오전10:00", "d", 1, "6"), v("오전10:00", "d", 1, "6")]);
      expect(r.bySlot[slot("10:00")]).toBe(1);
    });

    it("다른 상품 예약도 그 손님의 방문으로 셈 — 신규는 판매입장권 칸에만", () => {
      // 열쇠분실 1줄 + 입장권 1줄, 완료 2 → 둘 다 어제라 신규, 입장권 칸에
      const r = naverNewVisitors([v("오후10:00", "e", 2, "7", "열쇠분실[미반납]"), v("오후6:00", "e", 2, "8", "야간자유 입장권")]);
      expect(r.bySlot[slot("18:00")]).toBe(1);
      // 입장권 없이 다른 상품만 → 세지 않음
      expect(naverNewVisitors([v("오후10:00", "f", 1, "9", "열쇠분실[미반납]")]).people).toBe(0);
    });

    it("손님을 못 알아본 줄은 예전처럼 '완료 1' 이면 신규", () => {
      const r = naverNewVisitors([v("오후1:00", "", 1, "10"), v("오후1:00", "", 2, "11")]);
      expect(r.bySlot[slot("13:00")]).toBe(1);
      expect(r.unknown).toBe(2);
    });

    it("읽은 칸 + 목록 → 네이버 칸 (신규방문자는 목록으로)", () => {
      const r = naverPartFrom(
        "2026-10-04",
        [
          { product: P, time: "오전10:00", done: 3, first: 0 },
          { product: P, time: "오전10:30", done: 2, first: 0 },
        ],
        [v("오전10:00", "a", 1, "1"), v("오전10:30", "b", 2, "2"), v("오전10:00", "b", 2, "3")],
      );
      expect(r.part.newVisitors[slot("10:00")]).toBe(2);
      expect(r.part.newVisitors[slot("10:30")]).toBe(0);
      expect(r.part.noNew).toBeUndefined();
    });

    describe("문 연 뒤 다시 읽을 때 — 오늘 이용완료 목록에 나온 같은 손님 줄은 '완료 N' 에서 뺌", () => {
      it("어제 1줄 · 오늘 1줄 · 완료 2 → 어제 신규", () => {
        const r = naverNewVisitors([v("오전10:00", "a", 2, "1")], [v("오전10:30", "a", 2, "9")]);
        expect(r.bySlot[slot("10:00")]).toBe(1);
        expect(r.people).toBe(1);
      });

      it("어제 1줄 · 오늘 1줄 · 완료 3 → 예전에 온 손님", () => {
        expect(naverNewVisitors([v("오전10:00", "a", 3, "1")], [v("오전10:30", "a", 3, "9")]).people).toBe(0);
      });

      it("오늘 목록에 없는 손님은 예전 그대로 (완료 1 이면 신규)", () => {
        const r = naverNewVisitors([v("오전10:00", "a", 1, "1"), v("오전11:00", "b", 2, "2")], [v("오전10:30", "c", 1, "9")]);
        expect(r.people).toBe(1);
      });

      it("같은 예약번호가 오늘 목록에도 나오면 한 번만", () => {
        expect(naverNewVisitors([v("오전10:00", "a", 1, "1")], [v("오전10:30", "a", 1, "1")]).people).toBe(1);
      });

      it("어제 · 오늘 모두 온 손님 — 줄 수와 '완료 N' 만 (이름 없이)", () => {
        const r = naverRepeaters([v("오전10:00", "a", 2, "1"), v("오전10:00", "b", 4, "2"), v("오전11:00", "c", 1, "3")], [v("오전10:30", "a", 2, "9"), v("오후1:00", "b", 4, "8")]);
        expect(r).toEqual([
          { yesterday: 1, today: 1, done: 2, isNew: true },
          { yesterday: 1, today: 1, done: 4, isNew: false },
        ]);
      });

      it("네이버 칸에도 오늘 목록을 반영", () => {
        const r = naverPartFrom("2026-10-06", [{ product: P, time: "오전10:00", done: 1, first: 0 }], [v("오전10:00", "a", 2, "1")], [v("오전10:30", "a", 2, "9")]);
        expect(r.part.newVisitors[slot("10:00")]).toBe(1);
      });
    });
  });
});

describe("보고 칸 밖 시각 (2026-10-29 사장님 — 이벤트 때 19:30 넘어 온 손님이 20:00 예약)", () => {
  it("19:30 뒤는 19:30 칸 · 10:00 전은 10:00 칸 · 시각이 아니면 -1", () => {
    expect(["10:00", "19:30", "20:00", "21:30", "09:30", "12:00"].map(naverSlotIndex)).toEqual([0, 19, 19, 19, 0, 4]);
    expect([null, "", "8:00", "25:00"].map((t) => naverSlotIndex(t))).toEqual([-1, -1, -1, -1]);
  });
});

import { describe, expect, it } from "vitest";
import { closedDay, closedDayAt } from "../src/dates";

// 밤 마감 (2026-12-31 사장님 — 그룹웨어 영업마감정보 closeCap 과 같게)
const kst = (s: string) => new Date(Date.parse(`${s}+09:00`));
const fullOn = (...days: string[]) => (d: string) => days.includes(d);

describe("closedDayAt — 밤 22:00 뒤 그날 마감 자료가 다 들어오면 그날", () => {
  it("22:00 전에는 자료가 있어도 어제 (예전 그대로)", () => {
    expect(closedDayAt(kst("2026-12-31T21:59:00"), fullOn("2026-12-31", "2026-12-30"))).toBe("2026-12-30");
    expect(closedDayAt(kst("2026-12-31T11:00:00"), fullOn("2026-12-31"))).toBe(closedDay(kst("2026-12-31T11:00:00")));
  });
  it("22:00 뒤 카페 · 키즈 · 네이버가 다 있으면 오늘", () => {
    expect(closedDayAt(kst("2026-12-31T22:00:00"), fullOn("2026-12-31"))).toBe("2026-12-31");
    expect(closedDayAt(kst("2026-12-31T23:40:00"), fullOn("2026-12-31"))).toBe("2026-12-31");
  });
  it("22:00 뒤라도 다 안 들어왔으면 어제", () => {
    expect(closedDayAt(kst("2026-12-31T23:40:00"), fullOn())).toBe("2026-12-30");
  });
  it("자정 뒤 ~ 아침 10시 전: 어제 자료가 다 있으면 어제, 없으면 그제 (예전 그대로)", () => {
    expect(closedDayAt(kst("2027-01-01T01:00:00"), fullOn("2026-12-31"))).toBe("2026-12-31");
    expect(closedDayAt(kst("2027-01-01T09:59:00"), fullOn())).toBe("2026-12-30");
    expect(closedDayAt(kst("2027-01-01T10:00:00"), fullOn())).toBe("2026-12-31");
  });
});

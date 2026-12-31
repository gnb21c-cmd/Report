/* 자료 받기 상태 — 체험판이면 가짜 자료, 아니면 설치 주소의 열쇠로 클라우드에서
   → 폰 저장소 → 새로 온 것만 받기 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { addDays, cleanSettings, cleanSurveys, LIVE_FROM, newerRevisitOk, type DeskNaverNow, sampleReports, sampleSurveys, sampleUntilYesterday, sum, todayKst, type DayReport, type DeskRevisitOk, type LiveDoc, type ReportSettings, type StorePart, type SurveyDoc, type WeatherKey, type WeatherMap } from "@report/core";
import { boardKey, deskLiveNow, firebaseConfig, firebaseSource } from "./firebase";
import type { OfficeStatus, Source } from "./source";
import demoWeatherRaw from "./demoWeather.json";
import { clearCached, loadCached, local, saveCached } from "./cache";
import type { LiveBank } from "./bank";

export type Phase = "setup" | "nokey" | "loading" | "ready";

export interface DataState {
  phase: Phase;
  reports: DayReport[];
  /** 날짜별 날씨 (쌓아 두고 지난 날도 봄) */
  weather: WeatherMap;
  status: OfficeStatus | null;
  /** 마지막으로 새 자료를 확인한 시각 */
  syncedAt: string | null;
  syncing: boolean;
  error: string | null;
  source: Source["kind"];
  /** 보고 설정 (기간 스티커 · 휴일) — 계산 전에 applySettings */
  settings: ReportSettings | null;
  /** 오늘 마감 전 영업정보 — 오늘 · 어제의 live 문서 (폰에 쌓지 않음, 열려 있는 동안 5분마다 확인) */
  live: Record<string, LiveDoc | null>;
  /** 통합데스크 설문 집계 — 첫 화면 '설문조사' 칸 (없으면 null) */
  surveys: SurveyDoc | null;
  /** 통합데스크 이벤트 입장 수 — 날짜 → 그날 수 (매일 20:00 · 키즈 '이벤트 무료입장' = max(POS 0원 상품, 이것) · 2026-10-21) */
  deskEvents: Record<string, number>;
  /** 재방문 성공 (돈까스 쿠폰) 날마다 · 누적 — 통합데스크 이벤트 글(20:00) · 현황 글(오늘)에서 더 늦게 센 것 (2026-10-27 사장님, 지난 날 '입장권 판매 총 수량' 카드) */
  deskOk: DeskRevisitOk | null;
  /** 통합데스크 현황의 오늘 네이버 이용완료 · 확정(입장 전) — 첫 화면 키즈 칸 '예정 총 이용자수' (2026-12-01 · 폰에 쌓지 않음) */
  deskNaver: DeskNaverNow | null;
}

const SYNCED = "report.syncedAt";
const CURSOR = "report.reportCursor";
const WEATHER = "report.weather";
const WEATHER_CURSOR = "report.weatherCursor";
const SETTINGS = "report.settings";
const SURVEYS = "report.surveys";
const DESK_EVENTS = "report.deskEvents";
const DESK_OK = "report.deskOk";
/* 클라우드 무료 읽기 한도 (2026-12-24 — 하루 5만 번이 차 보고 앱이 멈춤): 화면을 켤 때마다 모음 전부를 다시 읽지 않음
   - 통합데스크 이벤트 입장 수: 전부는 7일에 한 번(처음 · 폰 저장이 비었을 때도), 평소엔 최근 7일 문서만 (통합데스크는 그날 · 며칠 안에만 다시 씀)
   - 설문: 3시간에 한 번 (통합데스크가 하루 한 번 보냄)
   - 화면을 다시 켠 지 2분 안이면 마감 전 영업정보만 */
const DESK_FULL_AT = "report.deskFullAt";
const DESK_RECENT_DAYS = 7;
const DESK_FULL_EVERY = 7 * 86400e3;
const SURVEYS_AT = "report.surveysAt";
const SURVEYS_EVERY = 3 * 3600e3;
const VIS_SYNC_GAP = 2 * 60e3;
const older = (key: string, ms: number) => {
  const at = local.get<string>(key);
  const t = at ? Date.parse(at) : NaN;
  return !Number.isFinite(t) || Date.now() - t > ms;
};
/** 체험판 재방문 성공 — 열흘 전 시작 · 날마다 몇 장 */
function demoRevisitOk(today: string): DeskRevisitOk {
  const days: Record<string, number> = {};
  for (let i = 1; i <= 9; i++) days[addDays(today, -i)] = [5, 4, 6, 3, 5, 4, 7, 4, 3][i - 1];
  days[today] = 2;
  return { from: addDays(today, -10), today: 2, total: Object.values(days).reduce((a, n) => a + n, 0), days, asOf: `${today} 13:50` };
}
/** 마지막으로 받은 마감 전 영업정보 (오늘 · 어제) — 다시 열 때 바로 보이게 */
const LIVE = "report.live";
/** 보고 문서 모양이 바뀌면(새 칸) 폰에 쌓인 자료를 한 번 처음부터 다시 받음 — 예전 화면이 새 칸을 모르고 지나친 문서를 다시 읽으려고 */
const DATA_SHAPE = "report.dataShape";
const SHAPE = "2026-10-extra-2"; // 2: 같은 시각 문서를 건너뛰던 받기 고침 → 한 번 더 처음부터

const LABEL: Record<WeatherKey, [string, string]> = { sunny: ["맑음", "☀️"], cloudy: ["구름", "☁️"], rain: ["비", "🌧️"], heavyrain: ["강우", "⛈️"], snow: ["눈", "❄️"] };
/** 체험판: 기상청에서 받아 둔 실제 날씨 (2025-01-01 ~ 만든 날) */
function demoWeather(): WeatherMap {
  const out: WeatherMap = {};
  for (const [date, [key, tempMax, tempMin, rainMm, src]] of Object.entries(demoWeatherRaw as unknown as Record<string, [WeatherKey, number | null, number | null, number | null, string]>))
    out[date] = { date, key, label: LABEL[key][0], icon: LABEL[key][1], tempMax, tempMin, rainMm, source: src === "o" ? "observed" : "forecast" };
  return out;
}

/** 체험판: 오늘 가짜 자료를 마감 전 영업정보로 */
function demoLive(today: string): LiveDoc {
  const r = sampleReports(today, today)[0];
  const at = new Date().toISOString();
  const fix = (p?: StorePart) => (p ? { p: { ...p, teams: sum(p.teamSizes) }, by: "체험판", at } : undefined);
  const naver = r?.naver ? { p: { v: 1 as const, date: today, tickets: r.naver.tickets, newVisitors: r.naver.tickets.map(() => 0), noNew: true }, by: "체험판", at } : undefined;
  return { date: today, at, cafe: fix(r?.cafe), kids: fix(r?.kids), naver, bank: { p: demoBank(today), at, by: "체험판" } };
}

/** 체험판: 일마감 전 계좌입출금 — 지어낸 시각 · 금액 (날마다 같게, 오늘은 지금 시각까지만) */
function demoBank(date: string): LiveBank {
  let seed = Number(date.replace(/-/g, "")) % 9973;
  const rnd = () => (seed = (seed * 7919 + 13) % 10007) / 10007;
  const nowHm = date === todayKst() ? new Date(Date.now() + 9 * 3600e3).toISOString().slice(11, 16) : "23:59";
  const make = (bank: string, name: string, tail: string, n: number, unset = false) => {
    const items: [string, "in" | "out", number][] = [];
    for (let i = 0; i < n; i++) {
      const m = 9 * 60 + Math.floor(rnd() * 12 * 60);
      const hm = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      const kind = rnd() < 0.6 ? "in" : "out";
      items.push([hm, kind, Math.round((kind === "in" ? 20000 + rnd() * 900000 : 5000 + rnd() * 400000) / 10) * 10]);
    }
    const shown = items.filter((x) => x[0] <= nowHm).sort((a, b) => a[0].localeCompare(b[0]));
    const tot = (k: "in" | "out") => shown.filter((x) => x[1] === k).reduce((a, x) => a + x[2], 0);
    return { bank, name, tail, unset, items: shown, in: tot("in"), out: tot("out") };
  };
  const accounts = [make("nh", "농협은행", "12", 7), make("shinhan", "신한은행", "34", 4), make("shinhan", "신한은행", "56", 1, true)];
  // 지난 날은 그날 밤 23:50 (한국 시각) 기준
  const base = date === todayKst() ? Date.now() : Date.parse(`${date}T14:50:00Z`);
  return {
    v: 1,
    date,
    at: new Date(base).toISOString(),
    lastSmsAt: new Date(base - 23 * 60e3).toISOString(),
    phoneAt: new Date(base - 4 * 60e3).toISOString(),
    in: accounts.reduce((a, x) => a + x.in, 0),
    out: accounts.reduce((a, x) => a + x.out, 0),
    accounts,
  };
}

/** 폰에 남긴 마감 전 영업정보 — 오늘 · 어제 것만 */
function cachedLive(): Record<string, LiveDoc | null> {
  const today = todayKst();
  const keep = [today, addDays(today, -1)];
  const c = local.get<Record<string, LiveDoc | null>>(LIVE) || {};
  return Object.fromEntries(Object.entries(c).filter(([d]) => keep.includes(d)));
}

/** 이 화면이 어디서 자료를 받는지 */
function pickSource(): { source: Source | null; phase: Phase; kind: Source["kind"] } {
  if (__DEMO__) return { source: null, phase: "ready", kind: "demo" };
  const cfg = firebaseConfig();
  if (!cfg) return { source: null, phase: "setup", kind: "cloud" };
  const board = boardKey();
  if (!board) return { source: null, phase: "nokey", kind: "cloud" };
  return { source: firebaseSource(cfg, board), phase: "loading", kind: "cloud" };
}

const byDate = (list: DayReport[]) => {
  const m = new Map<string, DayReport>();
  for (const r of list) m.set(r.date, r);
  return [...m.values()];
};

export function useData() {
  const picked = useMemo(pickSource, []);
  const [s, set] = useState<DataState>(() => ({
    phase: picked.phase,
    reports: __DEMO__ ? sampleUntilYesterday(todayKst()) : [],
    weather: __DEMO__ ? demoWeather() : local.get<WeatherMap>(WEATHER) || {},
    status: __DEMO__ ? { at: new Date().toISOString(), version: "체험판", lastDate: "", pending: 0, lastError: "" } : null,
    syncedAt: __DEMO__ ? new Date().toISOString() : local.get<string>(SYNCED),
    syncing: false,
    error: null,
    source: picked.kind,
    settings: (() => {
      const c = local.get<ReportSettings>(SETTINGS);
      return c ? cleanSettings(c) : null;
    })(),
    surveys: __DEMO__ ? sampleSurveys(todayKst()) : cleanSurveys(local.get<SurveyDoc>(SURVEYS)),
    deskEvents: __DEMO__ ? {} : local.get<Record<string, number>>(DESK_EVENTS) || {},
    deskOk: __DEMO__ ? demoRevisitOk(todayKst()) : local.get<DeskRevisitOk>(DESK_OK) || null,
    deskNaver: null,
    // 체험판: 첫 수집 시각(10:15) 뒤에만 오늘 마감 전 숫자
    live: __DEMO__ ? (new Date(Date.now() + 9 * 3600e3).toISOString().slice(11, 16) >= LIVE_FROM ? { [todayKst()]: demoLive(todayKst()) } : {}) : cachedLive(),
  }));

  /** 오늘 마감 전 영업정보 — 오늘 · 어제 live 문서 (읽기 2번, 아침 확정 수집 전에는 어제 것도 마감 전으로 보임) */
  const syncLive = useCallback(async () => {
    const src = picked.source;
    if (!src) return;
    const today = todayKst();
    const days = [today, addDays(today, -1)];
    // 받기에 실패한 날(인터넷 끊김)은 갖고 있던 것을 그대로 — 없는 문서(아직 수집 전)는 null
    const got = await Promise.all(days.map((d) => src.live(d).then((x) => ({ ok: true, x }), () => ({ ok: false, x: null }))));
    // 오늘 이벤트 입장 수 (통합데스크가 20:00 · 뒤에 바뀌면 다시 씀) — 문서 하나
    const ev = await src.deskEventDay(today).catch(() => null);
    // 통합데스크 현황 글 (오늘 것만) — 재방문 성공 지금(2026-10-27) · 네이버 입장 전 예약(첫 화면 키즈 칸, 2026-12-01)
    const dl = await src.deskLiveToday().then(
      (x) => ({ ok: true, x }),
      () => ({ ok: false, x: null }),
    );
    const okNow = dl.x && dl.x.revisit ? { ...dl.x.revisit, asOf: dl.x.at } : null;
    set((p) => {
      const live = Object.fromEntries(days.map((d, i) => [d, got[i].ok ? got[i].x : p.live[d] ?? null]));
      local.set(LIVE, live);
      let deskEvents = p.deskEvents;
      if (ev != null && deskEvents[today] !== ev) {
        deskEvents = { ...deskEvents, [today]: ev };
        local.set(DESK_EVENTS, deskEvents);
      }
      const deskOk = newerRevisitOk(p.deskOk, okNow);
      if (deskOk !== p.deskOk) local.set(DESK_OK, deskOk);
      // 받기에 실패했으면(인터넷 끊김) 갖고 있던 것 그대로
      const deskNaver = !dl.ok ? p.deskNaver : dl.x ? { day: dl.x.day, at: dl.x.at, done: dl.x.naver.done, conf: dl.x.naver.conf } : null;
      return { ...p, live, deskEvents, deskOk, deskNaver };
    });
  }, [picked]);

  const sync = useCallback(async () => {
    const src = picked.source;
    if (!src) return;
    // 오늘 마감 전 영업정보는 쌓인 자료를 읽기 전에 먼저 (폰에서 지난 자료 읽기가 몇 초 걸려 오늘이 늦게 보이던 것)
    void syncLive();
    set((p) => ({ ...p, syncing: true, error: null }));
    if (local.get<string>(DATA_SHAPE) !== SHAPE) {
      local.set(CURSOR, null);
      await clearCached();
      set((p) => ({ ...p, reports: [] }));
      local.set(DATA_SHAPE, SHAPE);
    }
    // 폰에 저장된 자료부터 바로 보여 줌
    const cached = await loadCached();
    set((p) => ({ ...p, reports: cached.length ? byDate([...p.reports, ...cached]) : p.reports, phase: "ready" }));
    try {
      const got = await src.reports(local.get<string>(CURSOR));
      await saveCached(got.reports);
      if (got.last) local.set(CURSOR, got.last);
      const haveEv = local.get<Record<string, number>>(DESK_EVENTS) || {};
      const deskFull = older(DESK_FULL_AT, DESK_FULL_EVERY) || !Object.keys(haveEv).length;
      const surveysDue = older(SURVEYS_AT, SURVEYS_EVERY);
      const [status, wx, settings, surveys, desk] = await Promise.all([
        src.status(),
        src.weather(local.get<string>(WEATHER_CURSOR)).catch(() => ({ days: [], last: null })),
        src.settings().catch(() => null),
        surveysDue ? src.surveys().catch(() => null) : Promise.resolve(null),
        src.deskEvents(deskFull ? undefined : DESK_RECENT_DAYS).catch(() => null),
      ]);
      // 최근 7일만 받았으면 갖고 있던 지난 날 수에 덮음 (전부 받았을 때는 그것으로 바꿈 — 예전과 같음)
      const deskEvents = desk ? (deskFull ? desk.counts : { ...haveEv, ...desk.counts }) : null;
      const stamp = new Date().toISOString();
      if (desk && deskFull) local.set(DESK_FULL_AT, stamp);
      if (surveys) local.set(SURVEYS_AT, stamp);
      local.set(SETTINGS, settings);
      if (surveys) local.set(SURVEYS, surveys);
      if (deskEvents) local.set(DESK_EVENTS, deskEvents);
      let weather = local.get<WeatherMap>(WEATHER) || {};
      if (wx.days.length) {
        weather = { ...weather };
        for (const w of wx.days) weather[w.date] = w;
        local.set(WEATHER, weather);
        if (wx.last) local.set(WEATHER_CURSOR, wx.last);
      }
      const now = new Date().toISOString();
      local.set(SYNCED, now);
      set((p) => ({ ...p, reports: got.reports.length ? byDate([...p.reports, ...got.reports]) : p.reports, status, weather, syncedAt: now, syncing: false, settings: JSON.stringify(settings) === JSON.stringify(p.settings) ? p.settings : settings, surveys: surveys && JSON.stringify(surveys) !== JSON.stringify(p.surveys) ? surveys : p.surveys, deskEvents: deskEvents && JSON.stringify(deskEvents) !== JSON.stringify(p.deskEvents) ? deskEvents : p.deskEvents, deskOk: (() => { const o = newerRevisitOk(p.deskOk, desk && desk.revisit); if (o !== p.deskOk) local.set(DESK_OK, o); return o; })() }));
    } catch (e) {
      set((p) => ({ ...p, syncing: false, error: (e as Error).message }));
    }
  }, [picked, syncLive]);

  /** 바뀐 마감 보고만 (밤 22:00 ~ 24:00, 켜 둔 화면 — 날씨 · 설정 · 통합데스크는 읽지 않음) */
  const syncReports = useCallback(async () => {
    const src = picked.source;
    if (!src || local.get<string>(DATA_SHAPE) !== SHAPE) return;
    try {
      const got = await src.reports(local.get<string>(CURSOR));
      if (!got.reports.length) return;
      await saveCached(got.reports);
      if (got.last) local.set(CURSOR, got.last);
      set((p) => ({ ...p, reports: byDate([...p.reports, ...got.reports]) }));
    } catch {
      /* 다음 차례에 다시 */
    }
  }, [picked]);

  /** 저장된 자료를 지우고 처음부터 다시 받음 */
  const reload = useCallback(async () => {
    local.set(CURSOR, null);
    local.set(WEATHER_CURSOR, null);
    local.set(WEATHER, null);
    local.set(DESK_FULL_AT, null);
    local.set(SURVEYS_AT, null);
    await clearCached();
    set((p) => ({ ...p, reports: [], weather: {} }));
    await sync();
  }, [sync]);

  useEffect(() => {
    if (s.phase === "loading") void sync();
    // 앱을 다시 열 때(폰 화면 켬)마다 새 자료 확인
    //   (방금 받았으면 — 2분 안 — 마감 전 영업정보만: 폰 화면을 자주 껐다 켜도 모음을 거듭 읽지 않게)
    const onVis = () => {
      if (document.visibilityState !== "visible") return;
      if (older(SYNCED, VIS_SYNC_GAP)) void sync();
      else void syncLive();
    };
    document.addEventListener("visibilitychange", onVis);
    // 열려 있는 동안 5분마다 마감 전 영업정보만 (문서 두 개 — 15분마다 매시 0 · 15 · 30 · 45분에 새로 옴)
    //   밤 22:00 ~ 24:00 은 바뀐 마감 보고까지 (2026-12-31 — 그날 마감이 들어오면 켜 둔 화면도 '마감 정보'로 넘어가게, 바뀐 것만 받음)
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void syncLive();
      if (new Date(Date.now() + 9 * 3600e3).getUTCHours() >= 22) void syncReports();
    }, 5 * 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 체험판: 통합데스크 체험판 현황(오늘로 옮긴 것)의 네이버 숫자 — 첫 화면 키즈 칸 '입장 전'
  useEffect(() => {
    if (!__DEMO__) return;
    deskLiveNow().then(
      ({ live }) => live && set((p) => ({ ...p, deskNaver: { day: live.day, at: live.at, done: live.naver.done, conf: live.naver.conf } })),
      () => undefined,
    );
  }, []);

  /** 고른 날의 live 문서 한 번 읽기 — 일마감 전 계좌입출금 상세에서 오늘 · 어제가 아닌 날을 볼 때 (2026-12-31, 폰에 쌓지 않음) */
  const liveOn = useCallback(
    async (date: string): Promise<LiveDoc | null> => {
      if (__DEMO__) return date <= todayKst() ? { date, at: new Date().toISOString(), bank: { p: demoBank(date) } } : null;
      const src = picked.source;
      return src ? src.live(date) : null;
    },
    [picked],
  );

  return { ...s, sync, reload, liveOn };
}

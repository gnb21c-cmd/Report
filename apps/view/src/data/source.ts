/* 자료를 어디서 받는지 — 클라우드 보관함(Firebase) · 체험판(가짜) */
import type { DayReport, DayWeather, DeskLive, DeskRevisitOk, LiveDoc, ReportSettings, SurveyDoc } from "@report/core";

/** (예전 C 상태 — 지금은 쓰지 않음) */
export interface OfficeStatus {
  at?: string;
  version?: string;
  lastDate?: string;
  pending?: number;
  lastError?: string;
  name?: string;
}

export interface Source {
  kind: "cloud" | "demo";
  /** after(받은 시각 ISO) 뒤에 올라온 보고 자료 · 다음에 쓸 표시 */
  reports(after: string | null): Promise<{ reports: DayReport[]; last: string | null }>;
  weather(after: string | null): Promise<{ days: DayWeather[]; last: string | null }>;
  status(): Promise<OfficeStatus | null>;
  /** 보고 설정 (기간 스티커 · 휴일) — 없으면 null */
  settings(): Promise<ReportSettings | null>;
  /** 오늘 마감 전 영업정보 — 그날 live 문서 (없으면 null) */
  live(date: string): Promise<LiveDoc | null>;
  /** 통합데스크 설문 집계 (설문 보고함 surveyInbox + 예전 settings/surveys, 없으면 null) */
  surveys(): Promise<SurveyDoc | null>;
  /** 통합데스크 이벤트 입장 수 — 날짜 → 그날 수 (deskStats/event-날짜 · 2026-10-21) · 재방문 성공(가장 최근 이벤트 글 · 2026-10-27) */
  //   recentDays 를 주면 오늘부터 그 날 수만큼의 event-날짜 문서 + revisit 문서만 (2026-12-24 — 화면을 켤 때마다 deskStats 전부를 읽어 클라우드 무료 읽기 한도를 크게 씀)
  deskEvents(recentDays?: number): Promise<{ counts: Record<string, number>; revisit: DeskRevisitOk | null }>;
  /** 통합데스크 현황 글(deskLive/now)의 오늘 것 (없으면 null) — 재방문 성공 지금(2026-10-27) · 네이버 입장 전 예약(첫 화면 키즈 칸, 2026-12-01) */
  deskLiveToday(): Promise<DeskLive | null>;
  /** 그날 하나만 (오늘 · 5분마다) — 문서가 없으면 null */
  deskEventDay(date: string): Promise<number | null>;
}


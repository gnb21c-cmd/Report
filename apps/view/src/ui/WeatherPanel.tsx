import type React from "react";
/* 총 매출 상자 오른쪽 — 2 × 2 칸: [기간 스티커] [날씨] / [최고기온] [최저기온] (지난 날도 쌓인 자료로 그대로) */
import { seasonOf, temp, WEATHER_SOURCE_TEXT, type DayWeather } from "@report/core";

export function WeatherPanel({ date, w, compact = false, innerRef }: { date: string; w?: DayWeather; compact?: boolean; innerRef?: React.Ref<HTMLDivElement> }) {
  const season = seasonOf(date);
  return (
    <div className={`wx${compact ? " compact" : ""}`} aria-label="그날 기간과 날씨" ref={innerRef}>
      <div className={`season s-${season.kind}`} title={season.name || "평상시"}>
        <span aria-hidden>{season.emoji}</span> {season.kind}
      </div>
      <div className="wx-row" title={w ? WEATHER_SOURCE_TEXT[w.source] : "날씨 자료 없음"}>
        <span className="wx-emoji" aria-hidden>
          {w?.icon || "❔"}
        </span>
        <span className="wx-text">
          {w?.label || "없음"}
          {w?.source === "forecast" && <small> 예보</small>}
        </span>
      </div>
      <div className="wx-row">
        <span className="wx-emoji" aria-hidden>
          🌡️
        </span>
        <span className="wx-text">
          <span className="wx-key">최고</span>
          {temp(w?.tempMax)}
        </span>
      </div>
      <div className="wx-row">
        <span className="wx-emoji" aria-hidden>
          🧊
        </span>
        <span className="wx-text">
          <span className="wx-key">최저</span>
          {temp(w?.tempMin)}
        </span>
      </div>
    </div>
  );
}

/** 금액 상자 + 날씨 — 위: 날짜 줄(한 줄 전체) / 아래 왼쪽: 금액·비교, 오른쪽: 날씨 2 × 2 (폰에서도 옆에) */
export function HeroBox(props: { label: React.ReactNode; value: string; children?: React.ReactNode; date: string; w?: DayWeather; onClick?: () => void; side?: React.ReactNode }) {
  const Tag = props.onClick ? "button" : "div";
  // side = 금액 바로 옆 칸 (키즈입장: 입장객 · 작년 같은 날 — 2026-12-10 사장님) — [금액 | 옆 칸 | 날씨] / 그 아래 비교 · 설명
  if (props.side)
    return (
      <Tag className={`card hero hero-box has-side${props.onClick ? " tap" : ""}`} onClick={props.onClick}>
        <span className="stat-label hero-label">{props.label}</span>
        <span className="hero-value">{props.value}</span>
        {props.side}
        <span className="hero-main">{props.children}</span>
        <WeatherPanel date={props.date} w={props.w} />
      </Tag>
    );
  return (
    <Tag className={`card hero hero-box${props.onClick ? " tap" : ""}`} onClick={props.onClick}>
      <span className="stat-label hero-label">{props.label}</span>
      <span className="hero-main">
        <span className="hero-value">{props.value}</span>
        {props.children}
      </span>
      <WeatherPanel date={props.date} w={props.w} />
    </Tag>
  );
}

/* ============================================================
   대시보드 — 달력에서 고른 마감일의 숫자
   ① 왼쪽 상자: 날씨 네 칸 + 날짜 · 마감일 매출 · 지난주 같은 요일 비교 (→ 하루 상세)
   ② 오른쪽: 바리스타 · 베이커리 · 키친 · 키즈입장 · 기타 — 왼쪽 상자 높이를 다섯으로 나눈 긴 상자, 금액은 원 단위 (→ 섹터 상세)
   ②-1 은행 칸 (2026-12-31 사장님 "b는 기타로 묶는 현재 그대로하되, 은행은 각각으로 두개 박스, 각각 두줄로") — ① · ② 바로 아래 한 줄에
      [농협은행] [신한은행] 나란히(그룹웨어 첫 화면과 같은 기준): 칸마다 두 줄 = 윗줄 입금 +금액 · 아랫줄 출금 −금액(0 이면 '0원'),
      그룹웨어가 은행 문자로 읽은 그날 입출금 (→ 그 은행 입금 내역 · 출금 내역 screens/BankDetail.tsx). 다른 은행 문자가 오면 칸이 더 생김
      위치는 마감 전 · 후 모든 날 같게. 글자는 칸에 맞춰(줄 바꿈 · 잘림 없이) 가능한 크게
   ③ 당월 매출 합계 · 전년 동기간 매출 합계 / OO년 총 매출 합계 (→ 누계 상세, 해는 마감일 따라)
   ④ 키즈 칸 (2026-12-01 사장님 — 그룹웨어와 같게): 띠 '아스타나키즈 (예정) 총 이용자수' + 네이버 판매 · 신규예약 · 현장 판매 · 작년 같은 날 (→ 각 상세)
      작년 같은 날 → 키즈 입장객 비교 (2026-12-17 사장님 — 작년 · 올해 총 수끼리 일일 · 월간 · 누적, 교환권 시절은 카페에서 쓴 키즈 교환권 장 수 — 2026-12-28)
      오늘(마감 전)만 첫 칸이 '오늘 현재 팔린 수량 (업데이트 시간기준)' → 누르면 키즈 실시간 (2026-10-16 — 키즈 POS 통합데스크의 지금 현황: 네이버 · 열쇠 · 입장료)
      지난 날(마감된 실적)은 '입장권 판매 총 수량' 숫자만 — 누를 수 없고 아래 글 없음 (근무자 오해 막음, 2026-10-25 사장님)
   ⑤ 카페 소비 인원 · 1인 평균소비 · 재방문 분석 세 칸 (설문조사 칸 자리, 2026-11-14 사장님) (소비 인원 → 상세) — 이름은 2026-10-13 사장님 지시 (예전 '카페아스타나 방문인원')
      설문조사(2026-10-14): 통합데스크가 20시에 남기는 설문 보고 — '현재 진행중 N건', 누르면 설문마다 항목을 순위 순(1위가 맨 위) · 응답 수 · %, 진행 중 · 최근 설문이 맨 위
   ⑥ 당월 · 전년 동기간 줄 다음에 자금 현황 — 잔액 합계 · 대출 제외 자금 (→ 자금 상세), 그 아래 OO년 총 매출 · 정산완료 줄
   ⑦ OO년 (현금/신용) 정산완료 합계 (1/1~마감일 통장에 들어온 카드 · 네이버페이 · 배달앱 · 현금매출) — 누계 줄 오른쪽 아래
   ============================================================ */
import { useEffect, useRef, useState } from "react";
import { WeatherPanel } from "../ui/WeatherPanel";
import { studyMemo, studyRead } from "../data/firebase";
import { LiveWarn, useLive } from "../ui/Live";
import { banksOf, minus, plus, type BankView } from "../data/bank";
import { useFit } from "../ui/fit";
import { addDays, BOXES, changePct, comparable, count, hasData, holidayName, kidsTickets, money, revisitOkLine, type DeskRevisitOk, todayKst, pct, SETTLE_LABEL, shortLabel, STORE_LABEL, surveyList, surveyRanked, won, type BoxKey, type CashSummary, type Dashboard, type DayKinds, type DayWeather, type KidsBand, type Metrics, type RevisitStudy, type SettleKind, type SurveyDoc } from "@report/core";

export type View =
  | { name: "home" }
  | { name: "day" }
  | { name: "sector"; box: BoxKey }
  | { name: "month" }
  | { name: "year" }
  | { name: "naver" }
  | { name: "kids"; key: "walkIn" | "eventFree" }
  | { name: "cash" }
  | { name: "settle" }
  | { name: "visitors" }
  | { name: "settings" }
  | { name: "kidsLive" }
  | { name: "kidsPeople" }
  | { name: "revisitStudy" }
  | { name: "bank"; bank: string };
export type Open = (v: View) => void;

export function Delta({ now, before, label, money = true, missing }: { now: number | null; before: number | null; label: string; money?: boolean; missing?: string }) {
  // 마감 전(하루가 안 끝난 숫자) · 확정 전은 하루 전체와 견주면 틀린 비교 → 숨김
  const live = useLive();
  if (live) return <span className="delta muted">{live.today ? "마감 전 · 비교는 마감 뒤" : "확정 전 · 비교는 확정 뒤"}</span>;
  const p = changePct(now, before);
  if (p == null) return <span className="delta muted">{missing || `${label} 비교 자료 없음`}</span>;
  const cls = p > 0 ? "up" : p < 0 ? "down" : "";
  return (
    <span className={`delta ${cls}`}>
      <span aria-hidden>{p > 0 ? "▲" : p < 0 ? "▼" : "–"}</span> {pct(p)}
      <span className="muted">
        {" "}
        {label}
        {money && before != null ? ` ${won(before)}` : ""}
      </span>
    </span>
  );
}

/** 작년 자료가 일부만 있을 때 안내 */
export function partial(m: Metrics): string | undefined {
  const n = Math.max(m.has.cafe, m.has.kids);
  return n ? `작년 자료 ${n}일치뿐 · 비교 안 함` : undefined;
}

export const Chevron = () => (
  <svg className="chev" viewBox="0 0 24 24" width="18" height="18" aria-hidden>
    <path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const BOX_LABEL: Record<BoxKey, string> = { 바리스타: "바리스타", 베이커리: "베이커리", 키친: "키친", 키즈입장료: "키즈입장", 기타: "기타" };

export type Settle = { total: number; by: Record<SettleKind, number>; days: number };

export function Home({ d, open, weather, cash, cashFrom, settle, surveys, revisitOk, band, bank }: { d: Dashboard; open: Open; weather?: DayWeather; cash?: CashSummary; cashFrom?: string | null; settle?: Settle; revisitOk?: DeskRevisitOk | null; surveys?: SurveyDoc | null; band?: KidsBand; bank?: BankView }) {
  const day = d.day;
  const nothing = day.has.cafe + day.has.kids === 0;
  const hol = holidayName(d.date);
  const live = useLive();
  // 지난 날 '입장권 판매 총 수량' 밑 줄: 재방문 N장 (現누적 NN장) — 재방문 이벤트 돈까스 쿠폰이 나간 수 (2026-10-27 사장님)
  const ok = revisitOkLine(revisitOk, d.date);

  return (
    <>
      <LiveWarn />
      {live?.today ? (
        nothing && (
          <div className="banner">
            {/* 아침 9시 55분부터 오늘 화면 — 첫 숫자가 오기 전 */}
            오늘 마감 전 숫자를 아직 받지 못했습니다. 첫 집계는 아침 10시이고, 그 뒤 15분마다 새로고침합니다.
          </div>
        )
      ) : nothing ? (
        <div className="banner">
          {/* 오늘은 아직 마감 전 — 다음 날 아침 사무실 입력 뒤에 보임 */}
          {d.date === todayKst()
            ? `선택하신 일자는 오늘(마감 전)입니다. ${Number(addDays(d.date, 1).slice(8, 10))}일 10시 후 확인해 주세요.`
            : `${shortLabel(d.date)} 자료가 없습니다 — 휴무이거나 아직 사무실에서 입력 전입니다.`}
        </div>
      ) : (
        <>
          {(day.has.cafe === 0 || day.has.kids === 0) && (
            <div className="banner" role="alert">
              <span aria-hidden>⚠</span> {day.has.cafe === 0 ? STORE_LABEL.cafe : STORE_LABEL.kids} 엑셀이 아직 입력되지 않았습니다.
            </div>
          )}
          {/* 키즈 포스 판매 없는 날 — 오케이포스 영수증 0건 (경고 아님, 2026-11-13 사장님) */}
          {day.has.kids > 0 && !!day.kidsNone && day.kidsNone >= day.has.kids && <div className="banner">{STORE_LABEL.kids} 포스 판매 없음 — 그날 오케이포스 영수증 0건 (현장 판매 0)</div>}
        </>
      )}

      <div className="day-top">
        <DayBox d={d} weather={weather} hol={hol} nothing={nothing} onClick={() => open({ name: "day" })} />
        <SectorBars d={d} open={open} />
      </div>
      {bank && <BankBoxes v={bank} open={open} />}

      {/* 키즈 칸 (섹터 바로 아래) — 그룹웨어 '오늘 실시간정보' 아스타나키즈 칸과 같게 (2026-12-01 사장님: 이벤트 무료입장은 이제 없음 · kidsBand.ts)
          띠 '… 아스타나키즈 (예정) 총 이용자수' + 네이버 판매(완료 · 입장전) · 네이버 신규예약 · 현장 판매 · 작년 같은 날 */}
      {band && <KidsBandRow b={band} open={open} okLine={ok && !band.live ? `재방문 ${count(ok.n, "장")} (現누적 ${count(ok.total, "장")})` : ""} />}

      {/* 그날 정보 — 카페 소비 인원 · 1인 평균소비 · 설문조사 세 칸 (키즈 입장 4칸 아래, 2026-10-13 사장님 지시로 순서 바꿈, 설문조사 2026-10-14) */}
      <div className="stats three trio">
        <button className="stat tap" onClick={() => open({ name: "visitors" })}>
          <div className="stat-label">
            카페 소비 인원 <Chevron />
          </div>
          <div className="stat-value">{count(day.visitors, "명")}</div>
          <span className="note">음료·맥주 {count(day.cups, "잔")} × 0.96</span>
        </button>
        <div className="stat">
          <div className="stat-label">1인 평균소비</div>
          <div className="stat-value">{day.avgSpend == null ? "—" : won(day.avgSpend)}</div>
          <span className="note">총 매출 ÷ 카페 소비 인원</span>
        </div>
        {/* 설문조사 칸 자리 → 재방문 분석 (2026-11-14 사장님 "이제 설문조사 하지 않으니") — 설문을 다시 하면 <SurveyBox doc={surveys ?? null} /> 로 되살림 */}
        <StudyBox open={open} />
      </div>

      {/* 1. 당월 매출 합계 · 2. 전년 동기간 매출 합계 (좌우 비교) — 카페 소비 인원 줄 아래 */}
      <div className="stats">
        <button className="stat tap" onClick={() => open({ name: "month" })}>
          <div className="stat-label">
            당월 매출 합계 <Chevron />
          </div>
          <DayKindsLine k={d.monthDays} />
          <div className="stat-value">{won(d.month.total)}</div>
          {/* 오늘 마감 전이면 누계는 어제까지 (d.cumTo) */}
          <span className="note period">({d.cumTo < d.month.from ? "오늘 마감 전 · 확정분 없음" : span(d.month.from, d.cumTo, true)})</span>
        </button>
        <button className="stat tap" onClick={() => open({ name: "month" })}>
          <div className="stat-label">
            전년 동기간 매출 합계 <Chevron />
          </div>
          <DayKindsLine k={d.lyMonthDays} />
          <div className="stat-value">{hasData(d.lyMonth) ? won(d.lyMonth.total) : "—"}</div>
          <span className="note period">({span(d.lyMonth.from, d.lyMonth.to, true)})</span>
        </button>
      </div>
      {/* 자금 현황 — 당월 · 전년 동기간 줄 아래, 올해 누계 줄 위 (2026-10-13 사장님 지시로 순서 바꿈). 누르면 계좌 · 적요까지 자세히 */}
      <button className="stat tap cash-stat" onClick={() => open({ name: "cash" })} aria-label="자금 현황 자세히">
        <div className="stat-label">
          자금 현황 · 잔액 합계 <small className="muted">증권계좌 별도</small> <Chevron />
        </div>
        {cash ? (
          <>
            <div className="stat-value">{money(cash.total, "KRW", false)}원</div>
            <CashBar inn={cash.krw.in} out={cash.krw.out} />
            {cashFrom && <span className="note">휴일 — 입출금 없음 · {shortLabel(cashFrom)} 잔액 그대로</span>}
            <span className="note">
              대출 제외 자금 <b className={cash.net < 0 ? "minus" : ""}>{cash.net < 0 ? `(${money(-cash.net, "KRW", false)})` : money(cash.net, "KRW", false)}원</b>
            </span>
          </>
        ) : (
          <span className="note">이날 자금 보고 없음 — 눌러서 가까운 날 보기</span>
        )}
      </button>

      {/* 3. OO년 총 매출 합계 · 4. OO년 (현금/신용) 정산완료 합계 — 자금 현황 아래 */}
      <div className="stats">
        <button className="stat tap" onClick={() => open({ name: "year" })}>
          <div className="stat-label">
            {d.date.slice(2, 4)}년 총 매출 합계 <Chevron />
          </div>
          <div className="stat-value">{won(d.year.total)}</div>
          <span className="note period">({d.cumTo < `${d.date.slice(0, 4)}-01-01` ? "오늘 마감 전 · 확정분 없음" : span(`${d.date.slice(0, 4)}-01-01`, d.cumTo, true)})</span>
        </button>
        <button className="stat tap" onClick={() => open({ name: "settle" })}>
          <div className="stat-label">
            {d.date.slice(2, 4)}년 (현금/신용) 정산완료 합계 <Chevron />
          </div>
          <div className="stat-value">{settle && settle.days > 0 ? won(settle.total) : "—"}</div>
          <span className="note period">({span(`${d.date.slice(0, 4)}-01-01`, d.date, false)})</span>
        </button>
      </div>
    </>
  );
}

/** 누계 기간에 영업한 날 — 평일(파랑) · 휴일(빨강, 토 · 일 · 공휴일) 날 수. 평일/휴일 차이로 매출이 다른지 감안하게 (2026-10-13 사장님) */
function DayKindsLine({ k }: { k: DayKinds }) {
  if (!k.weekday && !k.holiday) return null;
  return (
    <div className="day-kinds">
      <span className="dk-weekday">평일 {k.weekday}일</span>
      <span className="dk-holiday">휴일 {k.holiday}일</span>
    </div>
  );
}

/** 그날 원화 입금 · 출금 막대 (긴 쪽을 꽉 차게) */
function CashBar({ inn, out }: { inn: number; out: number }) {
  const max = Math.max(inn, out, 1);
  return (
    <div className="cash-bar" aria-label={`입금 ${money(inn, "KRW", false)}원, 출금 ${money(out, "KRW", false)}원`}>
      <div className="cb-row">
        <span className="cb-label">입금</span>
        <span className="cb-track">
          <span className="cb-fill in" style={{ width: `${(inn / max) * 100}%` }} />
        </span>
        <span className="cb-num in">+{money(inn, "KRW", false)}</span>
      </div>
      <div className="cb-row">
        <span className="cb-label">출금</span>
        <span className="cb-track">
          <span className="cb-fill out" style={{ width: `${(out / max) * 100}%` }} />
        </span>
        <span className="cb-num out">−{money(out, "KRW", false)}</span>
      </div>
    </div>
  );
}

/** 기간 글자 — '26년 10월 1일 ~ 10월 2일' (year=false 면 해 없이) */
export function span(from: string, to: string, year: boolean): string {
  // 날짜 안에서는 줄이 안 바뀌게 (좁은 폰에서는 '~' 앞뒤에서만)
  const nb = "\u00a0";
  const k = (x: string) => `${Number(x.slice(5, 7))}월${nb}${Number(x.slice(8, 10))}일`;
  return `${year ? `${from.slice(2, 4)}년${nb}` : ""}${k(from)} ~ ${from.slice(0, 4) !== to.slice(0, 4) ? `${to.slice(2, 4)}년${nb}` : ""}${k(to)}`;
}

/** 비교 % — 좁은 칸이라 정수(+12%), 1% 안쪽만 소수 한 자리(+0.4%) */
function pctWhole(p: number): string {
  return Math.abs(p) < 1 ? pct(p) : `${p > 0 ? "+" : ""}${Math.round(p)}%`;
}

/** 왼쪽 상자 — 날씨 네 칸 / 날짜 / 마감일 매출 / 금액 / 지난주 같은 요일 / 그 금액 대비 / 오르내린 금액 (%) */
function DayBox({ d, weather, hol, nothing, onClick }: { d: Dashboard; weather?: DayWeather; hol?: string | null; nothing: boolean; onClick: () => void }) {
  const live = useLive();
  const wxRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLSpanElement>(null);
  const valueRef = useRef<HTMLSpanElement>(null);
  const cmpRef = useRef<HTMLSpanElement>(null);
  const [, m, dd] = d.date.split("-").map(Number);
  const dateLine = `${m}월 ${dd}일(${d.weekday})${hol ? ` ${hol}` : ""}`;
  const kind = live?.today ? "마감 전 매출" : live ? "확정 전 매출" : "마감일 매출";
  const total = d.day.total;
  const before = d.prevWeek.m.total;
  const p = nothing ? null : changePct(total, before);
  // 비교 세 줄 — 마감 전 · 확정 전은 하루 전체와 견주면 틀린 비교라 숨김
  const cmp: [string, string, JSX.Element | string] = live
    ? [live.today ? "마감 전 정보라" : "확정 전 정보라", "지난주 비교는", live.today ? "마감 뒤에 보입니다" : "확정 뒤에 보입니다"]
    : p == null
      ? [`지난주 ${d.weekday}요일`, "비교 자료 없음", "\u00a0"]
      : [
          `지난주 ${d.weekday}요일`,
          `${won(before)} 대비`,
          <span className={p > 0 ? "up" : p < 0 ? "down" : ""}>
            {won(Math.abs(total - before))} {p > 0 ? "상승" : p < 0 ? "하락" : "변동 없음"} ({pctWhole(p)})
          </span>,
        ];
  const key = `${d.date}|${total}|${before}|${live?.today}|${!!live}|${weather?.label}|${weather?.tempMax}|${weather?.tempMin}`;
  useFit(wxRef, [key]);
  useFit(headRef, [key]);
  useFit(valueRef, [key]);
  useFit(cmpRef, [key]);
  return (
    <button className="card day-box tap" onClick={onClick} aria-label={`${dateLine} ${kind} ${won(total)}`}>
      <WeatherPanel date={d.date} w={weather} innerRef={wxRef} />
      <span className="db-amount">
        <span className="db-head" ref={headRef}>
          <span data-fit className="db-date">
            {dateLine}
          </span>
          <span data-fit className="db-kind">
            {kind}
          </span>
        </span>
        <span className="db-value-wrap" ref={valueRef}>
          <span data-fit className="db-value">
            {won(total)}
          </span>
        </span>
        <span className="db-cmp" ref={cmpRef}>
          {cmp.map((t, i) => (
            <span data-fit key={i} className="db-cmp-line">
              {t}
            </span>
          ))}
        </span>
      </span>
    </button>
  );
}

/** 오른쪽 긴 상자 다섯 — "바리스타 3,345,000원 (41%)" · 다섯 줄 글자 크기 같게 */
function SectorBars({ d, open }: { d: Dashboard; open: Open }) {
  const ref = useRef<HTMLDivElement>(null);
  const day = d.day;
  useFit(ref, [d.date, day.total, ...BOXES.map((b) => day.box[b])]);
  return (
    <div className="bars" role="list" ref={ref}>
      {BOXES.map((b) => (
        <button key={b} data-fit role="listitem" className="bar tap" onClick={() => open({ name: "sector", box: b })} aria-label={`${b} ${won(day.box[b])}`}>
          <span className="bar-label">{BOX_LABEL[b]}</span>
          <span className="bar-amt">
            {won(day.box[b])}
            <span className="bar-pct"> ({day.total > 0 ? Math.round((day.box[b] / day.total) * 100) : 0}%)</span>
          </span>
        </button>
      ))}
    </div>
  );
}

/** 은행 칸 (2026-12-31 사장님) — [농협은행] [신한은행] 나란히, 칸마다 두 줄: 입금 +금액 · 출금 −금액 (그룹웨어 BankLive.tsx BankBoxes 와 같은 기준)
    자료를 아직 못 받았으면 '…'(받는 중) · '—'(그날 은행 문자 자료 없음 · 모양이 틀려 뺌), 받았는데 거래가 없으면 '0원'.
    bank 를 넘기지 않는 화면(그룹웨어 영업마감정보 — 은행 칸은 그룹웨어 오늘 실시간정보에 따로 있음)은 칸째 없음 */
function BankBoxes({ v, open }: { v: BankView; open: Open }) {
  const ref = useRef<HTMLDivElement>(null);
  const banks = banksOf(v.state === "ok" ? v.bank : null);
  const ok = v.state === "ok";
  const blank = v.state === "loading" ? "…" : "—";
  useFit(ref, [v.state, ...banks.map((b) => `${b.bank}:${b.in}:${b.out}`)]);
  return (
    <div className="bank-row" role="list" ref={ref} aria-label="일마감 전 계좌입출금">
      {banks.map((b) => (
        <button
          key={b.bank}
          data-fit
          role="listitem"
          className="bar tap bank-box"
          onClick={() => open({ name: "bank", bank: b.bank })}
          aria-label={ok ? `${b.name} 입금 ${plus(b.in)} · 출금 ${minus(b.out)}` : `${b.name} 입출금 ${v.state === "loading" ? "받는 중" : "자료 없음"}`}
        >
          <span className="bar-label">{b.name}</span>
          <span className="bank-lines">
            <span className={ok && b.in ? "bk-in" : "bk-zero"}>
              <small>입금</small> {ok ? plus(b.in) : blank}
            </span>
            <span className={ok && b.out ? "bk-out" : "bk-zero"}>
              <small>출금</small> {ok ? minus(b.out) : blank}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}

/** 재방문 분석 칸 (2026-11-14 사장님 · 설문조사 칸 자리) — 키즈 포스에서 계산해 저장한 돈까스 이벤트 분석 한 줄, 누르면 자세히 (screens/RevisitStudy.tsx)
    N일 안 재방문 = 이벤트 기간 손님이 기한(19일) 안에 다시 온 비율 · 아래 = 직전 같은 기간 */
function StudyBox({ open }: { open: Open }) {
  const [s, setS] = useState<RevisitStudy | null | undefined>(studyMemo.v);
  useEffect(() => {
    if (studyMemo.v !== undefined) return;
    let alive = true;
    studyRead().then(
      (x) => alive && setS(x),
      () => alive && setS(null),
    );
    return () => {
      alive = false;
    };
  }, []);
  const D = s?.event.deadline ?? 19;
  const ev = s?.cohorts.find((c) => c.key === "event");
  const near = s?.cohorts.find((c) => c.key === "near");
  const p1 = (x: number) => `${(x * 100).toFixed(1)}%`;
  return (
    <button className="stat tap" onClick={() => open({ name: "revisitStudy" })}>
      <div className="stat-label">
        재방문 분석 <Chevron />
      </div>
      <div className="stat-value survey-value">
        <span className="sv-sub">{D}일 안 재방문</span>
        {ev ? p1(ev.at[D].p) : "—"}
      </div>
      <span className="note">{near ? `직전 같은 기간 ${p1(near.at[D].p)}` : s === undefined ? "받는 중…" : "키즈 포스에서 실행"}</span>
    </button>
  );
}

/** 설문조사 칸 (2026-11-14 부터 홈에 안 둠 — 설문을 다시 하면 되살림) — 통합데스크가 20시에 남기는 설문 집계. '현재 진행중 N건', 누르면 아래에서 올라오는 목록 */
function SurveyBox({ doc }: { doc: SurveyDoc | null }) {
  const [show, setShow] = useState(false);
  const today = todayKst();
  const list = surveyList(doc, today);
  const openN = list.filter((x) => x.open).length;
  return (
    <>
      <button className="stat tap" onClick={() => setShow(true)} aria-haspopup="dialog">
        <div className="stat-label">
          설문조사 <Chevron />
        </div>
        <div className="stat-value survey-value">
          <span className="sv-sub">현재 진행중</span>
          {count(openN, "건")}
        </div>
        <span className="note">통합데스크 · 매일 20시</span>
      </button>
      {show && <SurveySheet doc={doc} list={list} onClose={() => setShow(false)} />}
    </>
  );
}

/** 설문마다 항목을 순위 순(응답이 많은 것이 1위로 맨 위) · 응답 수 · % — 설문은 진행 중이 위, 그 안에서 최근 시작한 것이 맨 위 */
function SurveySheet({ doc, list, onClose }: { doc: SurveyDoc | null; list: ReturnType<typeof surveyList>; onClose: () => void }) {
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
  const at = doc?.at && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(doc.at) ? `${md(doc.at.slice(0, 10))} ${doc.at.slice(11, 16)}` : "";
  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet list-sheet" role="dialog" aria-label="설문조사" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head etc-head">
          <b>설문조사</b>
          <span className="muted">{at ? `${at} 집계` : "통합데스크 · 매일 20시"}</span>
        </div>
        <div className="sheet-scroll">
          {!list.length ? (
            <p className="empty">통합데스크에서 아직 받은 설문이 없습니다. 설문을 시작하면 매일 20시 집계가 여기에 보입니다.</p>
          ) : (
            list.map(({ survey: s, open }) => {
              const total = s.options.reduce((a, o) => a + o.n, 0);
              const rows = surveyRanked(s.options);
              const max = Math.max(1, ...s.options.map((o) => o.n));
              const sub = [`${md(s.from)} ~ ${s.to ? md(s.to) : ""}`, s.targets?.length ? s.targets.join(" · ") : "", `응답 ${count(total, "명")}`, s.excluded ? `제외 ${count(s.excluded, "명")}` : ""].filter(Boolean).join(" · ");
              return (
                <section key={s.id} className={`survey${open ? "" : " closed"}`}>
                  <div className="survey-head">
                    <b>{s.title}</b>
                    <span className={`survey-tag${open ? " on" : ""}`}>{open ? "진행 중" : s.from > todayKst() ? "시작 전" : "끝남"}</span>
                  </div>
                  <div className="note">{sub}</div>
                  <table className="bread-tbl survey-tbl">
                    <tbody>
                      {rows.map((o) => (
                        <tr key={o.no}>
                          <td className="survey-no">{o.rank}위</td>
                          <td>
                            {o.label}
                            <span className="survey-bar" style={{ width: `${(o.n / max) * 100}%` }} aria-hidden />
                          </td>
                          <td className="num">{count(o.n, "명")}</td>
                          <td className="num strong-num">{o.share.toFixed(1)}%</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td />
                        <td>합계</td>
                        <td className="num">{count(total, "명")}</td>
                        <td className="num">{total ? "100.0%" : "—"}</td>
                      </tr>
                    </tfoot>
                  </table>
                </section>
              );
            })
          )}
          <p className="note muted">아스타나키즈 통합데스크가 매일 20시에 남기는 기간 누적 (손님 이름 · 전화번호 없이 항목별 응답 수만) · 순위 순 · % 는 응답 합 기준 반올림 (제외는 빼고)</p>
        </div>
        <button className="ghost wide" onClick={onClose}>
          닫기
        </button>
      </div>
    </div>
  );
}

/** 키즈 칸 — 그룹웨어 '오늘 실시간정보' 아스타나키즈 칸과 같은 모양 (2026-12-01 사장님 · packages/core/src/kidsBand.ts)
    오늘: 띠 = 예정 총 이용자수(지금까지 이용 + 입장 전 예약) · 지난 날: 총 이용자수 */
function KidsBandRow({ b, open, okLine }: { b: KidsBand; open: Open; okLine: string }) {
  const n = (x: number) => x.toLocaleString("ko-KR");
  const WD = "일월화수목금토";
  const ymd = `${b.date.slice(2, 4)}년 ${Number(b.date.slice(5, 7))}월 ${Number(b.date.slice(8, 10))}일`;
  const lyD = `${Number(b.ly.date.slice(5, 7))}.${Number(b.ly.date.slice(8, 10))} ${WD[new Date(`${b.ly.date}T00:00:00Z`).getUTCDay()]}`;
  const naverAll = b.naverDone + (b.pending ?? 0);
  const sub = b.live
    ? `(현재 이용완료 ${n(b.done)}명${b.eventFree ? ` · 이벤트 무료 ${n(b.eventFree)}명 포함` : ""}${b.pending == null ? " · 입장 전 예약 수 모름" : ""})`
    : b.eventFree
      ? `(이벤트 무료 ${n(b.eventFree)}명 포함)`
      : "";
  return (
    <div className="kb">
      <button className="stat tap kb-head" onClick={() => open(b.live ? { name: "kidsLive" } : { name: "naver" })} title={b.live ? "키즈 실시간 — 통합데스크 지금 현황" : ""}>
        <span className="kb-when">
          {ymd} 아스타나키즈 {b.live ? "예정 " : ""}총 이용자수
        </span>
        <b className="stat-value kb-big">{n(b.planned)}명</b>
        {sub && <span className="kb-now">{sub}</span>}
        {okLine && <span className="kb-now">{okLine}</span>}
      </button>
      <div className="stats four">
        <button className="stat tap" onClick={() => open({ name: "naver" })}>
          <div className="stat-label">
            네이버
            <br />
            판매
          </div>
          <div className="stat-value">{n(naverAll)}장</div>
          <span className="note">{b.live ? (b.pending == null ? "(입장한 것만)" : `완료 ${n(b.naverDone)} · 입장전 ${n(b.pending)}`) : ""}</span>
        </button>
        <button className="stat tap" onClick={() => open({ name: "naver" })}>
          <div className="stat-label">
            네이버
            <br />
            신규예약
          </div>
          <div className="stat-value">{b.newV == null ? "—" : `${n(b.newV)}장`}</div>
          <span className="note">{b.newV == null ? "" : b.live ? "입장전 포함" : ""}</span>
        </button>
        <button className="stat tap" onClick={() => open({ name: "kids", key: "walkIn" })}>
          <div className="stat-label">
            현장
            <br />
            판매
          </div>
          <div className="stat-value">{n(b.walkIn)}장</div>
          <span className="note" />
        </button>
        {/* 작년 같은 날 → 키즈 입장객 비교 (작년 · 올해 총 수끼리 — 2026-12-17 사장님) */}
        <button className="stat tap" onClick={() => open({ name: "kidsPeople" })} title="작년 · 올해 입장객 총 수 비교 (일일 · 월간 · 누적)">
          <div className="stat-label">
            <span>
              작년 같은 날
              <br />
              <small className="kb-ly-d">({lyD}) ›</small>
            </span>
          </div>
          <div className="stat-value kb-ly">{b.ly.people == null ? "—" : `${n(b.ly.people)}명`}</div>
          <span className="note">{b.ly.monthPeople == null ? "" : `${Number(b.ly.month.slice(5, 7))}월 합계 ${n(b.ly.monthPeople)}명`}</span>
        </button>
      </div>
    </div>
  );
}

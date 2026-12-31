/* ============================================================
   키즈 입장권 상세
   네이버 판매 수 (11-8): 마감일 총판매수량 · 신규방문자 수 · 신규 비율
     시간대별 판매 막대 (마감일 · 이달 누계) — 작년 같은 날/같은 기간 = 회색, 올해 = 빨강
     날마다(이달) · 달마다(올해) · 올해 쌓은 판매수 선 — 작년 전체 = 회색, 올해 마감일까지 = 빨강
     작년 같은 기간 대비 증감 수 · 증감률 (분석 글 · 고치기 칸 없음 — 네이버는 A 에서 넣음)
   현장 판매 수 · 이벤트 무료입장: 1일 ~ 말일 막대 (작년 = 회색, 올해 = 빨강)
   네이버 판매 수 맨 위 재방문 간격 (2026-10-19 사장님): 통합데스크 일수 모음 — 지난 30일 한 줄 + 과거 · 이벤트 반반 많은 순 10개
   키즈 입장객 비교 (2026-12-17 사장님): 첫 화면 키즈 칸 '작년 같은 날'을 누르면 — 작년 · 올해 입장객 총 수(네이버 + 현장 + 이벤트,
     2026-03 까지 교환권 방식은 카페에서 쓴 키즈 교환권 장 수 — 2026-12-28)를 일일 · 월간 · 누적으로 (packages/core/src/kidsCompare.ts)
     네이버 판매 수 화면은 네이버끼리만 견줌 → 맨 위에서 이 화면으로
   ============================================================ */
import { useEffect, useMemo, useState } from "react";
import {
  addDays,
  changePct,
  kidsCompare,
  count,
  monthDaily,
  monthStart,
  NAVER_SLOTS,
  naverSlots,
  pct,
  lyCalendar,
  lyDay as lyOf,
  lySame,
  shortLabel,
  sum,
  yearMonthly,
  REVISIT_KINDS,
  REVISIT_SHOW,
  revisitGroup,
  revisitHasGroups,
  revisitShare,
  revisitShown,
  revisitStats,
  type Board,
  type DeskRevisit,
  type Metrics,
  type PeopleRow,
  type PeopleSum,
  type RevisitKind,
  type RevisitPeriod,
  type RevisitStats,
  type RevisitTop,
} from "@report/core";
import { BarChart } from "../charts/BarChart";
import { ChartCard, Legend } from "../charts/common";
import { LineChart, type Line } from "../charts/LineChart";
import { DetailHeader, md, Seg, Stat, type Nav } from "./parts";
import { deskRevisitNow } from "../data/firebase";

const LY = "var(--ly)";
const CUR = "var(--cur)";
const n = (v: number) => count(v);

/** 올해 · 작년 · 증감 · 증감률 한 줄 */
function CompareRow({ label, now, before, unit, ok }: { label: string; now: number; before: number; unit: string; ok: boolean }) {
  const p = ok ? changePct(now, before) : null;
  const d = now - before;
  return (
    <tr>
      <td>{label}</td>
      <td className="num">{count(now, unit)}</td>
      <td className="num">{ok ? count(before, unit) : "자료 없음"}</td>
      <td className={`num ${ok && d > 0 ? "up-text" : ok && d < 0 ? "down-text" : ""}`}>{ok ? `${d > 0 ? "+" : ""}${count(d, unit)}` : "—"}</td>
      <td className={`num ${p != null && p > 0 ? "up-text" : p != null && p < 0 ? "down-text" : ""}`}>{p == null ? "—" : pct(p)}</td>
    </tr>
  );
}

function CompareCard({ rows, unit, title = "작년 같은 기간과 비교" }: { rows: { label: string; now: Metrics; before: Metrics; pick: (m: Metrics) => number; has: (m: Metrics) => boolean }[]; unit: string; title?: string }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      <table>
        <thead>
          <tr>
            <th />
            <th className="num">올해</th>
            <th className="num">작년</th>
            <th className="num">증감</th>
            <th className="num">증감률</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <CompareRow key={r.label} label={r.label} now={r.pick(r.now)} before={r.pick(r.before)} unit={unit} ok={r.has(r.before)} />
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** 재방문 간격 (2026-10-19 사장님) — 통합데스크가 매일 20:00 보내는 일수 모음 (astanakiz docs/REVISIT.md · 손님 정보 없음)
    맨 위 한 줄 = 지난 30일 재방문 · 아래 반반 = 왼쪽 과거 · 오른쪽 이벤트, 많은 10개를 빨리 온 순(일수 짧은 순)으로 (2026-10-31 사장님 7 → 10)
    처음에는 많은 순 5개만 보이고 [모두 보기]를 누르면 10위까지 (2026-10-31 사장님)
    [전체 · 신규 · 기존] — 통합데스크가 무리를 보내면 (2026-10-31 사장님, 신규 = 4/1 이후 처음 온 유료 손님 · 기존 = 4/1 전부터 오던 손님)
    2026-11-16 사장님: '네이버 판매 수' 화면에서 '재방문 분석' 화면 맨 위로 옮김 (screens/RevisitStudy.tsx) */
export function RevisitCard({ board }: { board: Board }) {
  const [r, setR] = useState<DeskRevisit | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "none" | "bad" | "error">("loading");
  const [err, setErr] = useState("");
  const [all, setAll] = useState(false);
  const [kind, setKind] = useState<RevisitKind>("all");
  useEffect(() => {
    let alive = true;
    deskRevisitNow().then(
      (x) => {
        if (!alive) return;
        setR(x.revisit);
        setState(x.revisit ? "ok" : x.bad ? "bad" : "none");
      },
      (e) => {
        if (!alive) return;
        setErr(String((e && e.message) || e));
        setState("error");
      },
    );
    return () => {
      alive = false;
    };
  }, []);
  const ev = r?.event;
  // 아래 칸 숫자 — 통합데스크가 읽은 방문 기록 안에서만 · 비율 분모는 보고 앱 네이버 판매수량 (2026-10-23 사장님)
  const split = r ? revisitHasGroups(r) : false;
  const k: RevisitKind = split ? kind : "all";
  const pg = revisitGroup(r?.past, k);
  const eg = revisitGroup(ev, k);
  // 신규 · 기존은 그 무리 재방문 수로 월 평균 · 비율 대신 '전체 재방문 중 몇 %' (분모 네이버 판매수량은 무리로 못 나눔)
  const statsOf = (p: RevisitPeriod, g: typeof pg) => (g ? revisitStats(k === "all" ? p : { ...p, revisits: g.revisits, people: g.people }, r!.history, board) : null);
  const ps = r?.past ? statsOf(r.past, pg) : null;
  const es = r && ev && ev.started ? statsOf(ev, eg) : null;
  const most = Math.max(pg?.top.length ?? 0, eg?.top.length ?? 0);
  const noGroup = "통합데스크 새 판부터 보여요";
  return (
    <section className="card revisit" aria-label="재방문 간격">
      <h2>
        재방문 간격 <span className="sub">네이버 예약 손님이 다시 오기까지</span>
      </h2>
      {state === "loading" && <p className="sub">통합데스크 자료를 받는 중입니다…</p>}
      {state === "error" && <p className="sub">{err}</p>}
      {state === "none" && <p className="sub">재방문 간격이 아직 없어요 — 키즈 POS 통합데스크가 매일 20:00 에 보내요. 오지 않으면 통합데스크 운영 설정 → 설문조사의 보고 열쇠 · '재방문 간격' 줄을 확인해 주세요.</p>}
      {state === "bad" && <p className="sub">모양이 맞지 않아 숨겼어요 — 키즈 POS 통합데스크를 새 판으로 바꿔 주세요.</p>}
      {r && (
        <>
          {/* 위 한 줄 요약(지난 30일) · 맨 아래 설명은 뺌 (2026-10-23 사장님) — 기간은 숫자가 나온 날짜(방문 기록을 읽은 날부터)로 */}
          {split && (
            <>
              <div className="seg revisit-kinds" role="group" aria-label="손님 나누기">
                {REVISIT_KINDS.map((x) => (
                  <button key={x.key} className={k === x.key ? "on" : ""} aria-pressed={k === x.key} onClick={() => setKind(x.key)}>
                    {x.label}
                  </button>
                ))}
              </div>
              <p className="note revisit-kind-note">
                {k === "new" ? "신규 = 4/1 이후 처음 온 손님 (처음부터 유료)" : k === "old" ? "기존 = 4/1 전부터 오던 손님 (교환권 무료 → 유료)" : "신규 = 4/1 이후 처음 온 손님 · 기존 = 4/1 전부터 오던 손님"}
              </p>
            </>
          )}
          <div className="revisit-cols">
            <RevisitCol
              title="과거"
              range={ps && ps.days ? `${md(ps.from)} ~ ${md(ps.to)}` : ""}
              top={pg?.top || []}
              all={all}
              stats={ps && ps.days ? ps : null}
              share={k === "all" ? undefined : revisitShare(r.past, k)}
              empty={!r.past ? "기간 없음" : pg ? "아직 재방문 없음" : noGroup}
            />
            <RevisitCol
              title="이벤트"
              cur
              range={ev ? (es && es.days ? `${md(es.from)} ~ ${md(es.to)}` : `${md(ev.from)}부터`) : ""}
              end={ev && ev.end && ev.to < ev.end ? `${md(ev.end)}까지 진행` : ""}
              top={eg?.top || []}
              all={all}
              stats={es && es.days ? es : null}
              share={k === "all" ? undefined : revisitShare(ev, k)}
              empty={!ev ? "이벤트 기간 없음" : !ev.started ? `${md(ev.from)}부터 모아요` : eg ? "아직 재방문 없음" : noGroup}
            />
          </div>
          {most > REVISIT_SHOW && (
            <button className="ghost small revisit-more" onClick={() => setAll(!all)} aria-expanded={all}>
              {all ? `${REVISIT_SHOW}위까지만 보기` : `모두 보기 (${most}위까지)`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

/** share = 신규 · 기존을 볼 때 '전체 재방문 중 몇 %' (전체를 볼 때는 undefined → 재방문자 비율) */
function RevisitCol({ title, range, end, top, all, stats, share, empty, cur }: { title: string; range: string; end?: string; top: RevisitTop[]; all: boolean; stats: RevisitStats | null; share?: number | null; empty: string; cur?: boolean }) {
  return (
    <div className={`revisit-col${cur ? " cur" : ""}`}>
      <div className="revisit-head">
        <b>{title}</b>
        <span className="num">{range}</span>
      </div>
      {top.length ? (
        <ol>
          {/* 빨리 온 순(일수 짧은 순) — 가장 많은 것에 '최다' (2026-10-21 사장님) · 접어 두면 많은 순 5개만 */}
          {revisitShown(top, all).map((t) => (
            <li key={t.days}>
              <b className="num">{t.days}일</b>
              <span className="num">
                {t.rank === 1 && <span className="rk">최다 </span>}
                {count(t.count, "명")}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="sub">{empty}</p>
      )}
      {end && <div className="note">{end}</div>}
      {/* 아래 칸 — 월 평균 재방문 수 · 재방문자 비율 (2026-10-23 사장님). 30일이 안 모였으면 월 평균 대신 지금까지 수 */}
      {stats && (
        <dl className="revisit-stats">
          <div>
            <dt>{stats.perMonth != null ? "월 평균 재방문" : `재방문 (${count(stats.days)}일)`}</dt>
            <dd className="num">{count(stats.perMonth ?? stats.revisits, "번")}</dd>
          </div>
          {share === undefined ? (
            <div>
              <dt>재방문자 비율</dt>
              <dd className="num">{stats.rate == null ? "—" : `${stats.rate}%`}</dd>
            </div>
          ) : (
            <div>
              <dt>전체 재방문 중</dt>
              <dd className="num">{share == null ? "—" : `${share}%`}</dd>
            </div>
          )}
        </dl>
      )}
    </div>
  );
}

const slotTick = (i: number) => (i % 4 === 0 ? `${10 + i / 2}시` : null);
const slotTip = (i: number) => `${NAVER_SLOTS[i]} ~ ${NAVER_SLOTS[i + 1] || "20:00"}`;

export function NaverDetail(props: { board: Board; onPeople?: () => void } & Nav) {
  const { board, date, onPeople } = props;
  // 하루 비교의 작년 날 = lySame (날짜가 정해진 날 · 음력 휴일은 날짜 · 이름으로, 그 밖은 364일 전 — 2026-12-31) · 올해 누계는 364일
  const ly = lySame(date).date;
  const day = board.day(date);
  const lyDay = board.day(ly);
  const daySlots = naverSlots(board, date, date);
  const lyDaySlots = naverSlots(board, ly, ly);
  const monSlots = naverSlots(board, monthStart(date), date);
  // 이달 누계는 달력 날짜 (작년 같은 달 1일 ~ 같은 날짜) · 하루는 364일 전
  const lyMonSlots = naverSlots(board, lyCalendar(monthStart(date)), lyCalendar(date));
  const month = board.range(monthStart(date), date);
  const lyMonth = board.range(lyCalendar(monthStart(date)), lyCalendar(date));
  const year = board.range(`${date.slice(0, 4)}-01-01`, date);
  const lyYear = board.range(lyOf(`${date.slice(0, 4)}-01-01`), lyOf(date));
  const daily = monthDaily(board, "naver", date);
  const monthly = yearMonthly(board, "naver", date);
  const yearly = yearMonthly(board, "naver", date, true);
  const ratio = day.naver > 0 && day.newKnown ? Math.round((day.newVisitors / day.naver) * 1000) / 10 : null;
  const has = (m: Metrics) => m.has.naver + m.has.kids > 0;
  const lyY = ly.slice(0, 4);
  const lines = (cur: (number | null)[], last: (number | null)[]): Line[] => [
    { label: `작년 (${lyY})`, color: LY, values: last, weight: 2 },
    { label: "올해", color: CUR, values: cur, weight: 3 },
  ];
  const months = Array.from({ length: 12 }, (_, i) => `${i + 1}`);

  return (
    <>
      <DetailHeader title="네이버 판매 수" {...props} />
      <main className="content">
        {!day.naverInput && (
          <div className="banner">{day.has.kids ? `${shortLabel(date)} 네이버 표가 아직 입력되지 않아 키즈 POS(입장 발행 − 현장)로 추정한 값입니다.` : `${shortLabel(date)} 네이버 표가 아직 입력되지 않았습니다.`}</div>
        )}
        {/* 이 화면은 네이버끼리만 견줌 — 현장 판매까지 모든 입장객은 입장객 비교 화면 (2026-12-17 사장님) */}
        {onPeople && <PeopleLink onClick={onPeople} />}
        <div className="stats three">
          <Stat label="마감일 총판매수량" value={count(day.naver, "장")} note={has(lyDay) ? `작년 같은 날 ${count(lyDay.naver, "장")}` : undefined} />
          <Stat label="신규방문자 수" value={day.newKnown ? count(day.newVisitors, "명") : "—"} note={day.naverInput && !day.newKnown ? "지난 자료라 알 수 없음" : "방문 완료 1회째"} />
          <Stat label="총인원 대비 신규 비율" value={ratio == null ? "—" : `${ratio}%`} note="신규 ÷ 판매수량" />
        </div>

        <ChartCard
          title={`시간대별 판매 · ${shortLabel(date)}`}
          sub={`30분 칸 · 회색 = 작년 같은 날 (${md(ly)}) · 빨강 = 마감일`}
          legend={<Legend items={[{ label: `작년 ${md(ly)}`, color: LY, key: "rect" }, { label: `마감일 ${md(date)}`, color: CUR, key: "rect" }]} />}
          table={<SlotTable a={lyDaySlots.days ? lyDaySlots.tickets : null} b={daySlots.days ? daySlots.tickets : null} />}
        >
          <BarChart
            xs={NAVER_SLOTS}
            series={[
              { label: `작년 ${md(ly)}`, color: LY, values: lyDaySlots.days ? lyDaySlots.tickets : NAVER_SLOTS.map(() => null) },
              { label: `마감일 ${md(date)}`, color: CUR, values: daySlots.days ? daySlots.tickets : NAVER_SLOTS.map(() => null) },
            ]}
            xTick={slotTick}
            tipTitle={slotTip}
            fmt={(v) => count(v, "장")}
            axisFmt={n}
            label="시간대별 네이버 판매 (마감일)"
          />
        </ChartCard>

        <ChartCard
          title={`시간대별 판매 · 이달 누계 (${Number(date.slice(5, 7))}/1~${md(date)})`}
          sub={`회색 = 작년 같은 기간 (입력 ${lyMonSlots.days}일) · 빨강 = 올해 (입력 ${monSlots.days}일)`}
          legend={<Legend items={[{ label: "작년 같은 기간", color: LY, key: "rect" }, { label: "올해", color: CUR, key: "rect" }]} />}
          table={<SlotTable a={lyMonSlots.days ? lyMonSlots.tickets : null} b={monSlots.days ? monSlots.tickets : null} />}
        >
          <BarChart
            xs={NAVER_SLOTS}
            series={[
              { label: "작년 같은 기간", color: LY, values: lyMonSlots.days ? lyMonSlots.tickets : NAVER_SLOTS.map(() => null) },
              { label: "올해", color: CUR, values: monSlots.days ? monSlots.tickets : NAVER_SLOTS.map(() => null) },
            ]}
            xTick={slotTick}
            tipTitle={slotTip}
            fmt={(v) => count(v, "장")}
            axisFmt={n}
            label="시간대별 네이버 판매 (이달 누계)"
          />
        </ChartCard>

        <ChartCard title={`날마다 판매수 · ${Number(date.slice(5, 7))}월`} sub="회색 = 작년 같은 달 전체 · 빨강 = 올해 마감일까지" legend={<Legend items={lines(daily.cur, daily.ly).map((s) => ({ label: s.label, color: s.color }))} />} table={<ValTable xs={daily.days.map((d) => `${d}일`)} series={lines(daily.cur, daily.ly)} unit="장" />}>
          <LineChart xs={daily.days.map(String)} series={lines(daily.cur, daily.ly)} xTick={(i) => (i === 0 || (i + 1) % 5 === 0 ? `${i + 1}일` : null)} tipTitle={(i) => `${i + 1}일`} fmt={(v) => count(v, "장")} axisFmt={n} selected={Number(date.slice(8)) - 1} label="날마다 네이버 판매수" />
        </ChartCard>

        <ChartCard title="달마다 판매수" sub="회색 = 작년 12달 · 빨강 = 올해 (이번 달은 마감일까지)" legend={<Legend items={lines(monthly.cur, monthly.ly).map((s) => ({ label: s.label, color: s.color }))} />} table={<ValTable xs={months.map((m) => `${m}월`)} series={lines(monthly.cur, monthly.ly)} unit="장" />}>
          <LineChart xs={months} series={lines(monthly.cur, monthly.ly)} xTick={(i) => ((i % 2 === 0 && i !== 10) || i === 11 ? `${i + 1}월` : null)} tipTitle={(i) => `${i + 1}월`} fmt={(v) => count(v, "장")} axisFmt={n} selected={Number(date.slice(5, 7)) - 1} label="달마다 네이버 판매수" />
        </ChartCard>

        <ChartCard title="한 해 쌓은 판매수" sub="1월부터 달마다 쌓은 값 · 회색 = 작년 한 해 · 빨강 = 올해 마감일까지" legend={<Legend items={lines(yearly.cur, yearly.ly).map((s) => ({ label: s.label, color: s.color }))} />} table={<ValTable xs={months.map((m) => `${m}월`)} series={lines(yearly.cur, yearly.ly)} unit="장" />}>
          <LineChart xs={months} series={lines(yearly.cur, yearly.ly)} xTick={(i) => ((i % 2 === 0 && i !== 10) || i === 11 ? `${i + 1}월` : null)} tipTitle={(i) => `${i + 1}월까지`} fmt={(v) => count(v, "장")} axisFmt={n} selected={Number(date.slice(5, 7)) - 1} label="한 해 쌓은 네이버 판매수" />
        </ChartCard>

        <CompareCard
          unit="장"
          title="작년 같은 기간과 비교 (네이버 판매만)"
          rows={[
            { label: `마감일 (${md(date)})`, now: day, before: lyDay, pick: (m) => m.naver, has },
            { label: "이달 누계", now: month, before: lyMonth, pick: (m) => m.naver, has },
            { label: "올해 누계", now: year, before: lyYear, pick: (m) => m.naver, has },
          ]}
        />
        {month.newKnown > 0 && <p className="note center-note">이달 신규방문자 {count(month.newVisitors, "명")} (입력 화면에 넣은 {count(month.newKnown, "일")})</p>}
      </main>
    </>
  );
}

export function KidsBarsDetail(props: { board: Board; k: "walkIn" | "eventFree" } & Nav) {
  const { board, date, k } = props;
  const unit = "장";
  const title = k === "walkIn" ? "현장 판매 수" : "이벤트 무료입장";
  const ly = lyOf(date);
  const d = monthDaily(board, k, date);
  const day = board.day(date);
  const pick = (m: Metrics) => m[k];
  const has = (m: Metrics) => m.has.kids > 0;
  const month = board.range(monthStart(date), date);
  const lyMonth = board.range(lyCalendar(monthStart(date)), lyCalendar(date));
  const lyFull = sum(d.ly.map((v) => v || 0));
  const m = Number(date.slice(5, 7));
  return (
    <>
      <DetailHeader title={title} {...props} />
      <main className="content">
        <div className="stats three">
          <Stat label="마감일" value={day.has.kids ? count(pick(day), unit) : "—"} note={shortLabel(date)} />
          <Stat label="이달 누계" value={count(pick(month), unit)} note={`${m}/1 ~ ${md(date)}`} />
          <Stat label={`작년 ${Number(ly.slice(5, 7))}월 전체`} value={d.ly.some((v) => v != null) ? count(lyFull, unit) : "자료 없음"} />
        </div>
        <ChartCard
          title={`날마다 · ${m}월 1일 ~ 말일`}
          sub="회색 = 작년 같은 달 · 빨강 = 올해 (마감일까지)"
          legend={<Legend items={[{ label: `작년 ${ly.slice(0, 4)}`, color: LY, key: "rect" }, { label: "올해", color: CUR, key: "rect" }]} />}
          table={<ValTable xs={d.days.map((x) => `${x}일`)} series={[{ label: "작년", color: LY, values: d.ly }, { label: "올해", color: CUR, values: d.cur }]} unit={unit} />}
        >
          <BarChart
            xs={d.days.map(String)}
            series={[
              { label: `작년 ${ly.slice(0, 4)}`, color: LY, values: d.ly },
              { label: "올해", color: CUR, values: d.cur },
            ]}
            xTick={(i) => (i === 0 || (i + 1) % 5 === 0 ? `${i + 1}` : null)}
            tipTitle={(i) => `${m}월 ${i + 1}일`}
            fmt={(v) => count(v, unit)}
            axisFmt={n}
            label={`${title} 날마다`}
          />
        </ChartCard>
        <CompareCard
          unit={unit}
          rows={[
            { label: `마감일 (${md(date)})`, now: day, before: board.day(ly), pick, has },
            { label: "이달 누계", now: month, before: lyMonth, pick, has },
          ]}
        />
      </main>
    </>
  );
}

/** 네이버 판매 수 화면 맨 위 — 현장 판매까지 모든 입장객을 작년과 견주는 화면으로 */
function PeopleLink({ onClick }: { onClick: () => void }) {
  return (
    <button className="card tap people-link" onClick={onClick}>
      <span>
        <b>이 화면은 네이버 판매끼리만 견줘요</b>
        <span className="sub">현장 판매까지 모든 입장객을 작년과 견주려면</span>
      </span>
      <span className="people-link-go">입장객 비교 ›</span>
    </button>
  );
}

const WD = "일월화수목금토";
const mdw = (d: string) => `${md(d)}(${WD[new Date(`${d}T00:00:00Z`).getUTCDay()]})`;
type Per = "day" | "month" | "year";

/** 증감 두 줄 — '작년 41명' / '+5명 ▲12.2%' (견줄 자료가 없으면 까닭) */
function lyNote(row: PeopleRow, live: boolean) {
  if (!row.ok) return <span className="people-d">작년 자료가 모자라 견주지 않음</span>;
  const d = row.now.people - row.ly.people;
  const p = changePct(row.now.people, row.ly.people);
  return (
    <>
      <span className="people-d">작년 {count(row.ly.people, "명")}</span>
      {live ? (
        <span className="people-d muted">마감 뒤 견줌</span>
      ) : (
        <span className={`people-d ${d > 0 ? "up-text" : d < 0 ? "down-text" : ""}`}>
          {d > 0 ? "+" : ""}
          {count(d, "명")} {p == null ? "" : `${p > 0 ? "▲" : p < 0 ? "▼" : "–"} ${Math.abs(p).toFixed(1)}%`}
        </span>
      )}
    </>
  );
}

/** 무엇을 더했나 — 교환권 시절(2026-03 까지)은 카페에서 쓴 교환권 장 수, 2026-04 부터 네이버 · 현장 · 이벤트 (2026-12-28 사장님) */
function PartsTable({ now, ly, ok, live }: { now: PeopleSum; ly: PeopleSum; ok: boolean; live: boolean }) {
  const rows: [string, (s: PeopleSum) => number][] = [
    ...(now.voucher > 0 || ly.voucher > 0 ? ([["카페 교환권 사용", (s: PeopleSum) => s.voucher]] as [string, (s: PeopleSum) => number][]) : []),
    ["네이버", (s) => s.naver],
    ["현장 판매", (s) => s.walkIn],
    ["이벤트 무료 (한가위 등)", (s) => s.eventFree],
  ];
  const diff = (a: number, b: number) => (ok && !live ? `${a - b > 0 ? "+" : ""}${count(a - b)}` : "—");
  return (
    <table className="people-parts">
      <thead>
        <tr>
          <th />
          <th className="num">올해</th>
          <th className="num">작년</th>
          <th className="num">증감</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, pick]) => (
          <tr key={label}>
            <td>{label}</td>
            <td className="num">{count(pick(now))}</td>
            <td className="num">{ly.days ? count(pick(ly)) : "—"}</td>
            <td className="num">{ly.days ? diff(pick(now), pick(ly)) : "—"}</td>
          </tr>
        ))}
        <tr className="sum">
          <td>입장객 총 수</td>
          <td className="num">{count(now.people, "명")}</td>
          <td className="num">{ly.days ? count(ly.people, "명") : "—"}</td>
          <td className={`num ${ok && !live ? (now.people > ly.people ? "up-text" : now.people < ly.people ? "down-text" : "") : ""}`}>{ly.days ? diff(now.people, ly.people) : "—"}</td>
        </tr>
      </tbody>
    </table>
  );
}

/** 키즈 입장객 비교 (2026-12-17 사장님) — 첫 화면 키즈 칸 '작년 같은 날'을 누르면
    작년 · 올해 입장객 총 수를 같은 잣대로: 일일(작년 같은 날) · 월간(작년 같은 달 같은 날짜까지) · 누적(1월 1일부터)
    live = 오늘 마감 전 → 일일은 지금까지 · 월간 · 누적 · 그래프는 어제까지, pending = 입장 전 오늘 네이버 예약 (모르면 null) */
export function KidsPeopleDetail(props: { board: Board; live?: boolean; pending?: number | null } & Nav) {
  const { board, date, live = false, pending = null } = props;
  const k = useMemo(() => kidsCompare(board, date, live ? { cumTo: addDays(date, -1) } : {}), [board, date, live]);
  const [per, setPer] = useState<Per>("day");
  const to = k.cumTo;
  const m = Number(date.slice(5, 7));
  const lyY = String(Number(date.slice(0, 4)) - 1);
  const months = Array.from({ length: 12 }, (_, i) => `${i + 1}`);
  const lines = (cur: (number | null)[], last: (number | null)[]): Line[] => [
    { label: `작년 (${lyY})`, color: LY, values: last, weight: 2 },
    { label: "올해", color: CUR, values: cur, weight: 3 },
  ];
  const monthEmpty = k.month.now.from > k.month.now.to;
  const yearEmpty = k.year.now.from > k.year.now.to;
  const part = per === "day" ? k.day : per === "month" ? k.month : k.year;
  const partLive = live && per === "day";
  const span = (s: PeopleSum) => (s.from === s.to ? mdw(s.from) : `${md(s.from)} ~ ${md(s.to)}`);
  return (
    <>
      <DetailHeader title="키즈 입장객 비교" {...props} />
      <main className="content">
        {live && (
          <div className="banner">
            오늘은 마감 전 — 일일은 지금까지 입장한 수{pending != null ? ` (입장 전 오늘 예약 ${count(pending, "명")}까지 더하면 예정 ${count(k.day.now.people + pending, "명")})` : ""} · 월간 · 누적은 어제({md(to)})까지
          </div>
        )}
        <p className="note people-rule">
          입장객 총 수 = 2026년 4월부터 네이버 + 키즈 POS 현장 판매 + 이벤트 무료입장(한가위 등) · 2026년 3월까지(교환권 방식 — 작년 전체 · 올해 1 ~ 3월)는 카페에서 쓴 키즈 교환권 장 수
        </p>
        <div className="stats three people-stats">
          <Stat label={<>일일 · {mdw(date)}</>} value={k.day.now.days ? count(k.day.now.people, "명") : "—"} note={lyNote(k.day, live)} />
          <Stat label={<>월간 · {monthEmpty ? `${m}월` : span(k.month.now)}</>} value={monthEmpty ? "—" : count(k.month.now.people, "명")} note={monthEmpty ? "어제까지 자료가 아직 없음" : lyNote(k.month, false)} />
          <Stat label={<>누적 · {yearEmpty ? `${date.slice(0, 4)}년` : span(k.year.now)}</>} value={yearEmpty ? "—" : count(k.year.now.people, "명")} note={yearEmpty ? "어제까지 자료가 아직 없음" : lyNote(k.year, false)} />
        </div>
        <section className="card">
          <div className="card-head">
            <h2>무엇을 더했나</h2>
            <Seg<Per> value={per} options={[["day", "일일"], ["month", "월간"], ["year", "누적"]]} onChange={setPer} />
          </div>
          <p className="sub">
            올해 {part.now.from > part.now.to ? "—" : span(part.now)} · 작년 {part.ly.from > part.ly.to ? "—" : span(part.ly)}
            {per === "month" && k.month.lyFullOk ? ` · 작년 ${Number(k.month.lyFull.from.slice(5, 7))}월 전체 ${count(k.month.lyFull.people, "명")}` : ""}
          </p>
          <PartsTable now={part.now} ly={part.ly} ok={part.ok} live={partLive} />
          {(part.now.voucher > 0 || part.ly.voucher > 0) && (
            <p className="note">카페 교환권 사용 = 카페 POS 키즈 교환권 사용액 ÷ 교환권 값 (2025년 1월 평일 2만원 · 그 밖 3만원)</p>
          )}
          {!part.ok && part.ly.days > 0 && <p className="note">작년 같은 기간 자료가 {count(part.ly.days, "일")}치뿐이라 증감은 보이지 않음</p>}
        </section>
        <ChartCard
          title={`날마다 입장객 · ${m}월`}
          sub={`회색 = 작년 같은 요일 (364일 전) · 빨강 = 올해${live ? " (오늘은 지금까지)" : " 마감일까지"}`}
          legend={<Legend items={lines(k.daily.cur, k.daily.ly).map((s) => ({ label: s.label, color: s.color }))} />}
          table={<ValTable xs={k.daily.days.map((d) => `${d}일`)} series={lines(k.daily.cur, k.daily.ly)} unit="명" />}
        >
          <LineChart xs={k.daily.days.map(String)} series={lines(k.daily.cur, k.daily.ly)} xTick={(i) => (i === 0 || (i + 1) % 5 === 0 ? `${i + 1}일` : null)} tipTitle={(i) => `${m}월 ${i + 1}일`} fmt={(v) => count(v, "명")} axisFmt={n} selected={Number(date.slice(8)) - 1} label="날마다 키즈 입장객" />
        </ChartCard>
        <ChartCard
          title="달마다 입장객"
          sub={`회색 = 작년 · 빨강 = 올해 — 이번 달은 둘 다 ${Number(to.slice(8, 10))}일까지 (반 달과 한 달 전체를 견주지 않게)`}
          legend={<Legend items={lines(k.monthly.cur, k.monthly.ly).map((s) => ({ label: s.label, color: s.color }))} />}
          table={<ValTable xs={months.map((x) => `${x}월`)} series={lines(k.monthly.cur, k.monthly.ly)} unit="명" />}
        >
          <LineChart xs={months} series={lines(k.monthly.cur, k.monthly.ly)} xTick={(i) => ((i % 2 === 0 && i !== 10) || i === 11 ? `${i + 1}월` : null)} tipTitle={(i) => `${i + 1}월`} fmt={(v) => count(v, "명")} axisFmt={n} selected={m - 1} label="달마다 키즈 입장객" />
        </ChartCard>
        <ChartCard
          title="한 해 쌓은 입장객"
          sub={`1월부터 달마다 쌓은 수 · 회색 = 작년 · 빨강 = 올해 ${md(to)}까지 — 이번 달 칸은 작년도 같은 날짜까지`}
          legend={<Legend items={lines(k.cumulative.cur, k.cumulative.ly).map((s) => ({ label: s.label, color: s.color }))} />}
          table={<ValTable xs={months.map((x) => `${x}월`)} series={lines(k.cumulative.cur, k.cumulative.ly)} unit="명" />}
        >
          <LineChart xs={months} series={lines(k.cumulative.cur, k.cumulative.ly)} xTick={(i) => ((i % 2 === 0 && i !== 10) || i === 11 ? `${i + 1}월` : null)} tipTitle={(i) => `${i + 1}월까지`} fmt={(v) => count(v, "명")} axisFmt={n} selected={m - 1} label="한 해 쌓은 키즈 입장객" />
        </ChartCard>
        <p className="note center-note">일일은 작년 같은 날(날짜가 정해진 날 · 음력 휴일은 날짜 · 이름으로, 그 밖은 364일 전 같은 요일) · 월간은 작년 같은 달 같은 날짜까지 · 누적은 작년 같은 기간(364일 전)과 견줌 · 작년 자료가 80%에 못 미치면 견주지 않음</p>
      </main>
    </>
  );
}

function SlotTable({ a, b }: { a: number[] | null; b: number[] | null }) {
  return (
    <table>
      <thead>
        <tr>
          <th>시간</th>
          <th className="num">작년</th>
          <th className="num">올해</th>
        </tr>
      </thead>
      <tbody>
        {NAVER_SLOTS.map((s, i) => (
          <tr key={s}>
            <td>{s}</td>
            <td className="num">{a ? count(a[i], "장") : "—"}</td>
            <td className="num">{b ? count(b[i], "장") : "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ValTable({ xs, series, unit }: { xs: string[]; series: Line[] | { label: string; values: (number | null)[] }[]; unit: string }) {
  return (
    <table>
      <thead>
        <tr>
          <th />
          {series.map((s) => (
            <th key={s.label} className="num">
              {s.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {xs.map((x, i) => (
          <tr key={x}>
            <td>{x}</td>
            {series.map((s) => (
              <td key={s.label} className="num">
                {s.values[i] == null ? "—" : count(s.values[i]!, unit)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

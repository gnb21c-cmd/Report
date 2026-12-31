/* 섹터 시장 흐름 — 작년 같은 주 · 같은 달 · 같은 기간과 견줘 성장 · 하락 · 유지를 판단 (2026-12-31 사장님)
   "각 섹터 클릭시 시장 흐름 월, 년 시장 판단을 해볼 그래프 · 표 · ± 수치 · 성장 · 하락 · 유지 등 유의미성 분석"
   ① 판단 카드 — 최근 12주 작년 같은 주 대비 평균 · 흔들림 범위 → 유의미한 성장 / 하락 / 유지 / 판단 보류 (+ 베이커리 · 키친은 둘의 합계 판단)
   ② 주마다 ±% 막대 — 0 선 위 초록 · 아래 빨강 · 점선 = 평균 · 띠 = 흔들림 범위(띠가 0 선을 넘지 않으면 유의미)
   ③ 달마다 — 작년 같은 달(회색) · 올해(빨강) 막대 + 아래 ±%(요일 구성 맞춤) · 표
   ④ 해마다 — 1월 1일 ~ 마감일, 작년 같은 기간과 · 표
   계산은 packages/core/src/sectorTrend.ts — 화면은 그리기만 */
import { useMemo, useState } from "react";
import { addDays, count, sectorTrend, won, wonShort, type Board, type BoxKey, type SectorTrend, type SectorTrendMonth, type SectorTrendVerdict, type SectorTrendWeek } from "@report/core";
import { BarChart } from "../charts/BarChart";
import { ChartCard, Legend, niceTicks, Tooltip, useWidth, type TipRow } from "../charts/common";
import { md } from "./parts";

const pct = (r: number | null | undefined, digits = 1) => (r == null ? "—" : `${r > 0 ? "+" : ""}${(r * 100).toFixed(digits)}%`);
const tone = (r: number | null | undefined) => (r == null || r === 0 ? "var(--muted)" : r > 0 ? "var(--good)" : "var(--bad)");
const KIND_CLASS: Record<SectorTrendVerdict["kind"], string> = { 성장: "up", 하락: "down", 유지: "flat", "판단 보류": "wait" };
const monthName = (m: string) => `${m.slice(2, 4)}년 ${Number(m.slice(5, 7))}월`;
/** 달 바꿈 — 그 달의 값 (구성이 다르면 견주지 않음) · 요일 구성을 맞춘 값이 있으면 그것 */
const monthChg = (x: SectorTrendMonth) => (x.broken ? null : x.adjChg ?? x.chg);

export function SectorTrendCards({ board, box, date, name, live }: { board: Board; box: BoxKey; date: string; name: string; live: boolean }) {
  // 마감 전(확정 전) 숫자는 판단을 흔드니 그 전날까지로
  const base = live ? addDays(date, -1) : date;
  const t = useMemo(() => sectorTrend(board, box, base), [board, box, base]);
  const people = t.unit === "명";
  const fmt = (v: number) => (people ? count(v, "명") : won(v));
  const short = (v: number) => (people ? count(Math.round(v)) : wonShort(v));
  const basis = `${md(base)} 마감까지${live ? ` (${md(date)}은 마감 전 숫자라 뺌)` : ""}`;
  return (
    <>
      <VerdictCard t={t} name={name} basis={basis} />
      <WeekCard t={t} fmt={fmt} short={short} />
      <MonthCard t={t} fmt={fmt} short={short} />
      <YearCard t={t} fmt={fmt} short={short} />
    </>
  );
}

function VerdictRow({ v, label }: { v: SectorTrendVerdict; label: string }) {
  return (
    <div className="trend-kind-row">
      <span className="trend-when">{label}</span>
      <span className={`trend-kind ${KIND_CLASS[v.kind]}`}>{v.kind === "성장" || v.kind === "하락" ? `유의미한 ${v.kind}` : v.kind}</span>
      {v.pct != null && (
        <span className="trend-pct" style={{ color: tone(v.kind === "유지" ? 0 : v.pct) }}>
          {pct(v.pct)}
        </span>
      )}
      {v.lo != null && v.hi != null && (
        <span className="note">
          범위 {pct(v.lo)} ~ {pct(v.hi)} · ▲{v.up} ▼{v.down}
        </span>
      )}
    </div>
  );
}

/** 판단 묶음 — 최근 12주 · 지난 12달 · 엇갈림 한 줄 · 글 */
function VerdictBlock({ week, month, turn }: { week: SectorTrendVerdict; month: SectorTrendVerdict; turn?: string }) {
  return (
    <>
      <VerdictRow v={week} label="최근 12주" />
      <VerdictRow v={month} label="지난 12달" />
      {turn && <p className="trend-turn">{turn}</p>}
      <ul className="analysis">
        {[...week.lines, ...month.lines].map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </>
  );
}

function VerdictCard({ t, name, basis }: { t: SectorTrend; name: string; basis: string }) {
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>시장 흐름 판단 — {name}</h2>
          <p className="sub">작년 같은 주 · 같은 달 · 같은 기간과 견줌 · {basis}</p>
        </div>
      </div>
      <VerdictBlock week={t.verdict} month={t.monthVerdict} turn={t.turn} />
      {t.pair && (
        <div className="analysis-part">
          <h3>{t.pair.label}</h3>
          <VerdictBlock week={t.pair.verdict} month={t.pair.monthVerdict} turn={t.pair.turn} />
        </div>
      )}
      <p className="note trend-how">
        판단 = 작년 같은 주(364일 전 · 같은 요일) · 같은 달(요일 구성 맞춤)과 견준 변화의 평균과 흔들림 범위(평균 ± 표준오차 × 2). 범위가 0 을 넘지 않고 3% 넘게 움직였으면 '유의미한 성장 · 하락', 아니면 '유지', 견줄 칸이 6개 안 되면 '판단 보류'.
        설 · 추석이 한쪽에만 있거나 메뉴 · 분류 구성이 작년과 크게 다른 주 · 달은 판단에서 뺌.{t.unit === "명" ? " 키즈입장은 입장객 수로 봄." : ""}
      </p>
    </section>
  );
}

/** ② 주마다 작년 같은 주 대비 ±% — 0 선 가운데 위아래 막대 */
function WeekCard({ t, fmt, short }: { t: SectorTrend; fmt: (v: number) => string; short: (v: number) => string }) {
  const v = t.verdict;
  return (
    <ChartCard
      title="주마다 — 작년 같은 주 대비"
      sub="막대 = 그 주(월 ~ 일) 작년 같은 주보다 몇 % · 점선 = 평균 · 옅은 띠 = 흔들림 범위 (띠가 0 선을 넘지 않으면 유의미) · 회색 = 판단에서 뺀 주"
      legend={
        <Legend
          items={[
            { label: "늘어남", color: "var(--good)", key: "rect" },
            { label: "줄어듦", color: "var(--bad)", key: "rect" },
            { label: "뺀 주", color: "var(--ly)", key: "rect" },
          ]}
        />
      }
      table={
        <table className="day-cmp">
          <thead>
            <tr>
              <th>주</th>
              <th className="num">올해</th>
              <th className="num">작년 같은 주</th>
              <th className="num">±%</th>
              <th>비고</th>
            </tr>
          </thead>
          <tbody>
            {t.weeks.map((w) => (
              <tr key={w.from}>
                <td>
                  {md(w.from)} ~ {md(w.to)}
                </td>
                <td className="num">{w.ty == null ? "—" : short(w.ty)}</td>
                <td className="num">{w.ly == null ? "—" : short(w.ly)}</td>
                <td className="num" style={{ color: w.skip ? "var(--muted)" : tone(w.chg) }}>
                  {pct(w.chg)}
                </td>
                <td className="note">{w.skip || ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    >
      {t.weeks.some((w) => w.chg != null) ? (
        <ChangeBars weeks={t.weeks} mean={v.pct} lo={v.lo} hi={v.hi} fmt={fmt} />
      ) : (
        <p className="empty">작년 같은 주 자료가 쌓이면 나옵니다.</p>
      )}
    </ChartCard>
  );
}

function ChangeBars({ weeks, mean, lo, hi, fmt }: { weeks: SectorTrendWeek[]; mean: number | null; lo: number | null; hi: number | null; fmt: (v: number) => string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const h = 210;
  const pad = { l: 48, r: 8, t: 20, b: 24 };
  const iw = width - pad.l - pad.r;
  const ih = h - pad.t - pad.b;
  const vals = weeks.map((w) => (w.chg == null ? null : w.chg * 100));
  // 위(늘어남) · 아래(줄어듦)를 따로 — 줄어든 주가 없으면 아래 칸을 작게
  const pos = Math.max(0, ...vals.map((x) => x ?? 0), (hi ?? 0) * 100);
  const neg = Math.max(0, ...vals.map((x) => -(x ?? 0)), -(lo ?? 0) * 100);
  const step = niceTicks(Math.max(5, pos, neg), 2)[1] || 5;
  const top = Math.max(step, Math.ceil(pos / step) * step);
  const bottom = neg > 0 ? Math.ceil(neg / step) * step : step / 2;
  const ticks: number[] = [];
  for (let v = -Math.floor(bottom / step) * step; v <= top + 1e-9; v += step) ticks.push(Math.round(v));
  const n = weeks.length;
  const slot = iw / Math.max(1, n);
  const y = (p: number) => pad.t + ((top - p) / (top + bottom)) * ih;
  const zero = y(0);
  const idxAt = (clientX: number, rect: DOMRect) => {
    const px = ((clientX - rect.left) / rect.width) * width;
    return Math.max(0, Math.min(n - 1, Math.floor((px - pad.l) / slot)));
  };
  const valSize = slot < 22 ? 0 : slot < 30 ? 10 : 12;
  return (
    <div className="chart" ref={ref}>
      <svg width={width} height={h} role="img" aria-label="주마다 작년 같은 주 대비 변화">
        {ticks.map((tk) => (
          <g key={tk}>
            <line x1={pad.l} x2={width - pad.r} y1={y(tk)} y2={y(tk)} className={tk === 0 ? "baseline" : "grid"} />
            <text x={pad.l - 6} y={y(tk)} className="axis" textAnchor="end" dominantBaseline="middle">
              {tk > 0 ? `+${tk}%` : `${tk}%`}
            </text>
          </g>
        ))}
        {lo != null && hi != null && <rect x={pad.l} y={y(hi * 100)} width={iw} height={Math.max(1, y(lo * 100) - y(hi * 100))} className="trend-band" />}
        {hover != null && <rect x={pad.l + hover * slot} y={pad.t} width={slot} height={ih} className="hover-band" />}
        {weeks.map((w, i) => {
          const p = vals[i];
          if (p == null) return null;
          const w0 = slot * 0.62;
          const yy = y(p);
          const color = w.skip ? "var(--ly)" : p >= 0 ? "var(--good)" : "var(--bad)";
          return (
            <g key={w.from}>
              <rect x={pad.l + i * slot + (slot - w0) / 2} y={Math.min(yy, zero)} width={w0} height={Math.max(1, Math.abs(zero - yy))} rx={Math.min(3, w0 / 4)} fill={color} />
              {valSize > 0 && (
                <text x={pad.l + i * slot + slot / 2} y={p >= 0 ? yy - 4 : yy + valSize + 2} textAnchor="middle" className="bar-top" style={{ fontSize: valSize, fill: color }}>
                  {`${p > 0 ? "+" : ""}${Math.round(p)}`}
                </text>
              )}
            </g>
          );
        })}
        {mean != null && <line x1={pad.l} x2={width - pad.r} y1={y(mean * 100)} y2={y(mean * 100)} className="trend-mean" />}
        {weeks.map((w, i) =>
          i % 2 === (n - 1) % 2 ? (
            <text key={w.from} x={pad.l + i * slot + slot / 2} y={h - 6} className="axis" textAnchor="middle">
              {md(w.from)}
            </text>
          ) : null,
        )}
        <rect
          x={0}
          y={0}
          width={width}
          height={h}
          fill="transparent"
          style={{ touchAction: "pan-y" }}
          onPointerMove={(e) => setHover(idxAt(e.clientX, e.currentTarget.getBoundingClientRect()))}
          onPointerLeave={() => setHover(null)}
        />
      </svg>
      {hover != null && (
        <Tooltip
          x={pad.l + hover * slot + slot / 2}
          y={4}
          width={width}
          title={`${md(weeks[hover].from)} ~ ${md(weeks[hover].to)}`}
          rows={(
            [
              { color: "var(--cur)", key: "rect", label: "올해", value: weeks[hover].ty == null ? "자료 없음" : fmt(weeks[hover].ty!) },
              { color: "var(--ly)", key: "rect", label: "작년 같은 주", value: weeks[hover].ly == null ? "자료 없음" : fmt(weeks[hover].ly!) },
              { label: "작년 대비", value: pct(weeks[hover].chg) },
            ] as TipRow[]
          ).concat(weeks[hover].skip ? [{ label: "판단에서 뺌", value: weeks[hover].skip! }] : [])}
        />
      )}
    </div>
  );
}

/** ③ 달마다 — 작년 같은 달과 */
function MonthCard({ t, fmt, short }: { t: SectorTrend; fmt: (v: number) => string; short: (v: number) => string }) {
  const ms = t.months;
  const below = ms.map((x) => {
    const c = monthChg(x);
    if (x.broken) return { text: "×", color: "var(--muted)" };
    // 설 · 추석이 한쪽 달에만 — 숫자는 보이되 회색(판단에서 뺌)
    return c == null ? { text: "", color: "var(--muted)" } : { text: `${c > 0 ? "+" : ""}${Math.round(c * 100)}`, color: x.lunar ? "var(--muted)" : tone(c) };
  });
  return (
    <ChartCard
      title="달마다 — 작년 같은 달과"
      sub={`회색 = 작년 같은 달 · 빨강 = 올해 · 아래 숫자 = 작년 대비 %(요일 구성 맞춤) · × = 구성이 달라 견주지 않음 · 회색 숫자 = 설 · 추석이 한쪽 달에만 있어 판단에서 뺌 · 가로 = 달 (${monthName(ms[0].month)} → ${monthName(ms[ms.length - 1].month)}, 이번 달은 마감일까지)`}
      legend={
        <Legend
          items={[
            { label: "작년 같은 달", color: "var(--ly)", key: "rect" },
            { label: "올해", color: "var(--cur)", key: "rect" },
          ]}
        />
      }
      table={
        <table className="day-cmp">
          <thead>
            <tr>
              <th>달</th>
              <th className="num">올해</th>
              <th className="num">작년</th>
              <th className="num">±</th>
              <th className="num">±%</th>
              <th className="num">요일 맞춤</th>
            </tr>
          </thead>
          <tbody>
            {ms.map((x) => (
              <tr key={x.month}>
                <td>
                  {monthName(x.month)}
                  {x.partial ? ` (${Number(x.to.slice(8, 10))}일까지)` : ""}
                  {x.lunar && <div className="note">{x.lunar}</div>}
                </td>
                <td className="num">{x.ty == null ? "—" : short(x.ty)}</td>
                <td className="num">{x.ly == null ? "—" : short(x.ly)}</td>
                <td className="num" style={{ color: tone(x.broken ? null : x.chg) }}>
                  {x.ty != null && x.ly != null ? `${x.ty - x.ly > 0 ? "+" : ""}${short(x.ty - x.ly)}` : "—"}
                </td>
                <td className="num" style={{ color: tone(x.broken ? null : x.chg) }}>
                  {x.broken ? "견주지 않음" : pct(x.chg)}
                </td>
                <td className="num" style={{ color: tone(monthChg(x)) }}>
                  {x.broken ? "—" : pct(x.adjChg)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    >
      {ms.some((x) => x.ty != null) ? (
        <BarChart
          xs={ms.map((x) => x.month)}
          series={[
            { label: "작년 같은 달", color: "var(--ly)", values: ms.map((x) => x.ly) },
            { label: "올해", color: "var(--cur)", values: ms.map((x) => x.ty) },
          ]}
          xTick={(i) => (ms[i].month.endsWith("-01") ? "1월" : String(Number(ms[i].month.slice(5, 7))))}
          tipTitle={(i) => `${monthName(ms[i].month)}${ms[i].partial ? ` (1 ~ ${Number(ms[i].to.slice(8, 10))}일)` : ""}`}
          tipExtra={(i) => {
            const x = ms[i];
            const rows: TipRow[] = [{ label: "작년 대비", value: x.broken ? "견주지 않음" : pct(x.chg) }];
            if (!x.broken && x.adjChg != null) rows.push({ label: "요일 구성 맞춤", value: pct(x.adjChg) });
            if (x.broken) rows.push({ label: "까닭", value: x.broken.why });
            if (x.lunar) rows.push({ label: "판단에서 뺌", value: x.lunar });
            return rows;
          }}
          fmt={fmt}
          axisFmt={short}
          below={below}
          belowSize={10.5}
          padL={56}
          label="달마다 작년 같은 달과"
          height={230}
        />
      ) : (
        <p className="empty">자료가 쌓이면 나옵니다.</p>
      )}
    </ChartCard>
  );
}

/** ④ 해마다 — 1월 1일 ~ 마감일, 작년 같은 기간과 */
function YearCard({ t, fmt, short }: { t: SectorTrend; fmt: (v: number) => string; short: (v: number) => string }) {
  const ys = t.years;
  if (!ys.length) return null;
  const last = ys[ys.length - 1];
  return (
    <ChartCard
      title="해마다 — 작년 같은 기간과"
      sub={`올해는 1월 1일 ~ ${md(last.to)} · 작년 막대도 같은 기간 · 아래 숫자 = 작년 대비 %`}
      legend={
        <Legend
          items={[
            { label: "작년 같은 기간", color: "var(--ly)", key: "rect" },
            { label: "그해", color: "var(--cur)", key: "rect" },
          ]}
        />
      }
      table={
        <table className="day-cmp">
          <thead>
            <tr>
              <th>해</th>
              <th className="num">합계</th>
              <th className="num">작년 같은 기간</th>
              <th className="num">±</th>
              <th className="num">±%</th>
            </tr>
          </thead>
          <tbody>
            {ys.map((x) => (
              <tr key={x.year}>
                <td>
                  {x.year}년{x.partial ? ` (~${md(x.to)})` : ""}
                </td>
                <td className="num">{x.total == null ? "—" : short(x.total)}</td>
                <td className="num">{x.ly == null ? "—" : short(x.ly)}</td>
                <td className="num" style={{ color: tone(x.chg) }}>
                  {x.total != null && x.ly != null ? `${x.total - x.ly > 0 ? "+" : ""}${short(x.total - x.ly)}` : "—"}
                </td>
                <td className="num" style={{ color: tone(x.chg) }}>
                  {pct(x.chg)}
                  {x.broken ? " *" : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      }
    >
      <BarChart
        xs={ys.map((x) => x.year)}
        series={[
          { label: "작년 같은 기간", color: "var(--ly)", values: ys.map((x) => x.ly) },
          { label: "그해", color: "var(--cur)", values: ys.map((x) => x.total) },
        ]}
        top={ys.map((x) => (x.total == null ? null : short(x.total)))}
        xTick={(i) => `${ys[i].year}년${ys[i].partial ? " (누계)" : ""}`}
        tipTitle={(i) => `${ys[i].year}년 ${ys[i].partial ? `1월 1일 ~ ${md(ys[i].to)}` : "한 해"}`}
        tipExtra={(i) => [{ label: "작년 대비", value: pct(ys[i].chg) }]}
        fmt={fmt}
        axisFmt={short}
        below={ys.map((x) => (x.chg == null ? { text: "", color: "var(--muted)" } : { text: `${pct(x.chg)}${x.broken ? " *" : ""}`, color: tone(x.chg) }))}
        padL={56}
        label="해마다 작년 같은 기간과"
        height={200}
      />
      {ys.some((x) => x.broken) && (
        <p className="note">
          * 작년 일부 달은 구성이 달라 참고만 — {[...new Set(ys.filter((x) => x.broken).map((x) => x.broken!.why))].join(" · ")}
        </p>
      )}
    </ChartCard>
  );
}

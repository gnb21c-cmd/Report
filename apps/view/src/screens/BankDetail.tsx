/* ============================================================
   일마감 전 계좌입출금 (2026-12-31 사장님) — 첫 화면 오른쪽 여섯째 칸을 누르면
   그룹웨어 서버가 은행 문자(법인폰 '은행문자 알림')로 읽은 그날 입출금 — 마감 전에 알 수 있고, 은행 문자가 잘 들어오는지 바로 확인
   - 맨 위: 입금 합계 · 출금 합계 (건수) + 기준 시각 · 마지막 은행 문자 · 법인폰 마지막 소식
   - 은행 · 계좌(끝자리)마다: 시각 순 [시각 | 입금/출금 | 금액(+/−)] + 그 계좌 입금 · 출금 합계
   - 숫자 · 시각만 (거래처 · 적요 · 잔액은 자금 현황 · 그룹웨어 현금흐름/마감 등록에서)
   - 오늘 · 어제는 첫 화면이 5분마다 받는 문서 그대로, 그 앞 날은 열 때 한 번 읽음 (live/{날짜})
   ============================================================ */
import { useEffect, useState } from "react";
import { money, shortLabel, todayKst, type LiveDoc } from "@report/core";
import { bankCounts, bankOf, kstHm, type LiveBank, type LiveBankAccount } from "../data/bank";
import { DetailHeader, type Nav } from "./parts";

const krw = (v: number) => `${money(v, "KRW", false)}원`;

export function BankDetail({
  live,
  liveOn,
  ...nav
}: { live: Record<string, LiveDoc | null>; liveOn: (date: string) => Promise<LiveDoc | null> } & Nav) {
  const date = nav.date;
  const cached = date in live;
  const [got, setGot] = useState<Record<string, { doc: LiveDoc | null; error?: string }>>({});
  useEffect(() => {
    if (cached || got[date]) return;
    let alive = true;
    liveOn(date).then(
      (doc) => alive && setGot((g) => ({ ...g, [date]: { doc } })),
      (e) =>
        alive &&
        setGot((g) => ({ ...g, [date]: { doc: null, error: e instanceof Error ? e.message : String(e) } })),
    );
    return () => {
      alive = false;
    };
  }, [date, cached, got, liveOn]);
  const one = cached ? { doc: live[date] } : got[date];
  const raw = one?.doc as (LiveDoc & { bank?: unknown }) | null | undefined;
  const bank = one ? bankOf(raw, date) : null;
  return (
    <>
      <DetailHeader title="계좌입출금" {...nav} />
      <main className="content cash-detail bank-detail">
        {!one ? (
          <p className="empty">{shortLabel(date)} 입출금을 받는 중입니다…</p>
        ) : one.error ? (
          <div className="banner">받지 못했습니다 — {one.error}</div>
        ) : !bank ? (
          <div className="card">
            <p className="empty">
              {raw?.bank != null
                ? `${shortLabel(date)} 계좌 입출금 자료의 모양이 맞지 않아 보이지 않게 뺐습니다.`
                : date === todayKst()
                  ? "오늘 계좌 입출금을 아직 받지 못했습니다 — 은행 문자가 오면 그룹웨어가 바로 넣습니다."
                  : `${shortLabel(date)} 계좌 입출금 기록이 없습니다.`}
            </p>
          </div>
        ) : (
          <Body bank={bank} />
        )}
      </main>
    </>
  );
}

function Body({ bank }: { bank: LiveBank }) {
  const n = bankCounts(bank);
  const today = bank.date === todayKst();
  return (
    <>
      <section className="card cash-hero">
        <div className="ch-row">
          <span className="ch-label">
            입금 합계 <small className="muted">{n.in}건</small>
          </span>
          <span className="ch-value small in">+{krw(bank.in)}</span>
        </div>
        <div className="ch-row">
          <span className="ch-label">
            출금 합계 <small className="muted">{n.out}건</small>
          </span>
          <span className="ch-value small out">−{krw(bank.out)}</span>
        </div>
        <div className="ch-sub">
          일마감 전 · {today ? "지금까지" : "그날"} · 기준 {kstHm(bank.at, bank.date)} · 마지막 은행 문자{" "}
          {kstHm(bank.lastSmsAt, bank.date)} · 법인폰 마지막 소식 {kstHm(bank.phoneAt, bank.date)}
        </div>
      </section>
      {bank.accounts.length === 0 && (
        <div className="card">
          <p className="empty">연결된 계좌가 없습니다.</p>
        </div>
      )}
      {bank.accounts.map((a, i) => (
        <Account key={`${a.bank}-${a.tail}-${i}`} a={a} />
      ))}
      <p className="note bank-note">
        은행 문자(법인폰)로 읽은 입출금만 보입니다. 거래처 · 적요 · 잔액은 자금 현황(사무실 마감 뒤)에서
        봅니다.
      </p>
    </>
  );
}

function Account({ a }: { a: LiveBankAccount }) {
  const ins = a.items.filter((x) => x[1] === "in").length;
  const outs = a.items.length - ins;
  return (
    <section className="card bank-acc">
      <h2>
        {a.name} <small className="muted">끝 {a.tail}</small>
        {a.unset && <small className="bank-unset">자금요약 줄 아직 안 정함</small>}
      </h2>
      {a.items.length === 0 ? (
        <p className="empty">아직 입출금 문자가 없습니다.</p>
      ) : (
        <table className="bread-tbl bank-tbl">
          <thead>
            <tr>
              <th>시각</th>
              <th>구분</th>
              <th className="num">금액</th>
            </tr>
          </thead>
          <tbody>
            {a.items.map(([hm, kind, amt], i) => (
              <tr key={i}>
                <td>{hm}</td>
                <td className={kind}>{kind === "in" ? "입금" : "출금"}</td>
                <td className={`num ${kind}`}>
                  {kind === "in" ? "+" : "−"}
                  {money(amt, "KRW", false)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={2}>입금 {ins}건</td>
              <td className="num in">+{money(a.in, "KRW", false)}</td>
            </tr>
            <tr>
              <td colSpan={2}>출금 {outs}건</td>
              <td className="num out">−{money(a.out, "KRW", false)}</td>
            </tr>
          </tfoot>
        </table>
      )}
    </section>
  );
}

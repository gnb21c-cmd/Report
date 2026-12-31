/* ============================================================
   은행 입출금 (2026-12-31 사장님) — 첫 화면 은행 칸 [농협은행] · [신한은행] 을 누르면 그 은행만
   그룹웨어 서버가 은행 문자(법인폰 '은행문자 알림')로 읽은 그날 입출금 — 마감 전에 알 수 있고, 은행 문자가 잘 들어오는지 바로 확인
   (그룹웨어 report-view/src/BankLive.tsx BankSheet 와 같은 내용 — b 는 다른 상세처럼 화면 하나로, 날짜를 넘겨 지난 날도 봄)
   - 맨 위: 입금 합계 +금액 · 출금 합계 −금액 · 순증감 ± + 마지막 은행 문자 · 법인폰 마지막 소식
   - 입금 내역 · 출금 내역 따로: 시각 순 [시각 | (이 은행 계좌가 둘 이상이면) 계좌 끝자리 | 금액] + 합계 n건
   - 숫자 · 시각만 (거래처 · 적요 · 잔액은 자금 현황 · 그룹웨어 현금흐름/마감 등록에서)
   - 오늘 · 어제는 첫 화면이 5분마다 받는 문서 그대로, 그 앞 날은 열 때 한 번 읽음 (live/{날짜}) — App.tsx bankFor · wantLive
   ============================================================ */
import { useEffect } from "react";
import { LIVE_BANK_NAMES, shortLabel, todayKst } from "@report/core";
import { banksOf, kstHm, minus, plus, signed, type BankRow, type BankSum, type BankView } from "../data/bank";
import { DetailHeader, type Nav } from "./parts";

export function BankDetail({
  bank,
  view,
  want,
  ...nav
}: {
  /** 은행 (nh · shinhan · ibk) */
  bank: string;
  /** 그날 은행 자료 상태 (은행 칸이 없는 날은 undefined) */
  view: (date: string) => BankView | undefined;
  /** 그날 live 문서가 없으면 한 번 읽어 달라고 함 */
  want: (date: string) => void;
} & Nav) {
  const date = nav.date;
  useEffect(() => want(date), [date, want]);
  const v = view(date);
  const name = LIVE_BANK_NAMES[bank] || "은행";
  const b = v?.state === "ok" ? banksOf(v.bank).find((x) => x.bank === bank) || null : null;
  return (
    <>
      <DetailHeader title={`${name} 입출금`} {...nav} />
      <main className="content cash-detail bank-detail">
        {!v ? (
          <div className="card">
            <p className="empty">{shortLabel(date)}은 은행 문자 입출금 자료가 없습니다 (은행 칸은 2027년 1월 1일부터).</p>
          </div>
        ) : v.state === "loading" ? (
          <p className="empty">{shortLabel(date)} 입출금을 받는 중입니다…</p>
        ) : v.state === "error" ? (
          <div className="banner">받지 못했습니다 — {v.error}</div>
        ) : v.state === "bad" ? (
          <div className="card">
            <p className="empty">{shortLabel(date)} 계좌 입출금 자료의 모양이 맞지 않아 보이지 않게 뺐습니다.</p>
          </div>
        ) : v.state === "none" ? (
          <div className="card">
            <p className="empty">
              {date === todayKst()
                ? "오늘 계좌 입출금을 아직 받지 못했습니다 — 은행 문자가 오면 그룹웨어가 바로 넣습니다."
                : `${shortLabel(date)} 계좌 입출금 기록이 없습니다.`}
            </p>
          </div>
        ) : (
          <Body b={b || { bank, name, ins: [], outs: [], in: 0, out: 0, many: false, unset: false }} lastSmsAt={v.bank.lastSmsAt} phoneAt={v.bank.phoneAt} date={date} />
        )}
        <p className="bank-note">
          법인폰이 받은 은행 입출금 문자만 (시각 순) — 거래처 · 적요 · 잔액은 자금 현황(사무실 마감 뒤)에서 봅니다. 문자가 늦거나 빠지면 여기에도 없습니다.
        </p>
      </main>
    </>
  );
}

function Body({ b, lastSmsAt, phoneAt, date }: { b: BankSum; lastSmsAt: string | null; phoneAt: string | null; date: string }) {
  const net = b.in - b.out;
  return (
    <>
      <p className="bank-when">
        마지막 은행 문자 <b>{kstHm(lastSmsAt, date)}</b> · 법인폰 마지막 소식 <b>{kstHm(phoneAt, date)}</b>
      </p>
      <section className="card bank-total">
        <div>
          <span>
            입금 합계 <small className="muted">{b.ins.length}건</small>
          </span>
          <b className={b.in ? "bk-in" : "bk-zero"}>{plus(b.in)}</b>
        </div>
        <div>
          <span>
            출금 합계 <small className="muted">{b.outs.length}건</small>
          </span>
          <b className={b.out ? "bk-out" : "bk-zero"}>{minus(b.out)}</b>
        </div>
        <div className="net">
          <span>순증감</span>
          <b className={net > 0 ? "bk-in" : net < 0 ? "bk-out" : "bk-zero"}>{signed(net)}</b>
        </div>
      </section>
      {b.unset && <p className="bank-unset">자금요약 줄을 아직 정하지 않은 계좌의 문자도 들어 있습니다 (그룹웨어 데이터 수집관리 → 은행 문자 → 계좌).</p>}
      <List title="입금 내역" rows={b.ins} side="in" sum={b.in} many={b.many} />
      <List title="출금 내역" rows={b.outs} side="out" sum={b.out} many={b.many} />
    </>
  );
}

function List({ title, rows, side, sum, many }: { title: string; rows: BankRow[]; side: "in" | "out"; sum: number; many: boolean }) {
  const word = side === "in" ? "입금" : "출금";
  const amt = side === "in" ? plus : minus;
  return (
    <section className="card">
      <h2>{title}</h2>
      {rows.length === 0 ? (
        <p className="empty">받은 {word} 문자가 없습니다.</p>
      ) : (
        <table className="bread-tbl bank-tbl">
          <thead>
            <tr>
              <th>시각</th>
              {many && <th>계좌</th>}
              <th className="num">금액</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x, i) => (
              <tr key={`${x.time}|${i}`}>
                <td>{x.time}</td>
                {many && <td>{x.tail ? `끝 ${x.tail}` : "번호 없음"}</td>}
                <td className={`num bk-${side}`}>{amt(x.amount)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={many ? 2 : 1}>
                {word} 합계 {rows.length}건
              </td>
              <td className={`num ${sum ? `bk-${side}` : "bk-zero"}`}>{amt(sum)}</td>
            </tr>
          </tfoot>
        </table>
      )}
    </section>
  );
}

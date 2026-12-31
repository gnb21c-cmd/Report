/* ============================================================
   D  — 베이커리 매니저 작업지시 (…/d/, 매니저 폰)
        [주간 잠정] 목요일 아침 6시에 나온 다음 주 월 ~ 일 계획을 요일별로 잠정 확정 (목 18시 마감)
        [최종 확정] 매일 15시에 나온 3일 뒤 최종안을 18시 전에 확정 (금 → 월 … 목 → 일)
                    날짜를 골라 지난 날 · 오늘 수량도 보고 고침 — 생산날 아침 6시 뒤에 바꾸면 한 번 더 묻고 그 수량이 그날 생산 기록 (2026-11-01 사장님)
        [명령서] 오늘 생산 · 내일 준비 (카톡 보내기) · [결과] 날짜별 생산 · 판매 · 50% · 폐기 · [1~4주] 전망
   D-1 — 현장 태블릿 (…/d1/<열쇠>/, 로그인 없음): 아침 6시부터 오늘 생산 + 내일 준비 두 칸 · 날짜를 넘겨 지난 날 · 앞날도 봄 (읽기만, 2026-11-01)
   매출 금액은 어디에도 보이지 않음 (수량 · 예상 손님 수만). 규칙은 packages/core/src/bakery.ts
   ============================================================ */
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  addDays,
  Board,
  breadLabel,
  breadNameOn,
  breadNewName,
  CONFIRM_DEADLINE,
  count,
  dayChangeAt,
  dayChanged,
  dayResult,
  DAY_FINAL_TIME,
  EXTRA_FROM,
  extraQty,
  failOpen,
  failQty,
  validFloorKey,
  announcedUntil,
  displayDays,
  FINAL_LEAD,
  FAIL_BY_FLOOR,
  isKitchenBread,
  KITCHEN_BREAD,
  KITCHEN_QTY,
  withKitchen,
  floorFinal,
  floorLabel,
  nowKst,
  orderRows,
  orderText,
  productionStarted,
  shortLabel,
  snapUnit,
  planUnit,
  roundUpUnit,
  sortBread,
  stepGroup,
  stepOf,
  SELL_OUT_TARGET,
  SELL_OUT_RULE_FROM,
  producedOf,
  weekday,
  weekDates,
  weekPlanDay,
  WEEKDAY_KO,
  visiblePlan,
  WEEK_PLAN_TIME,
  type BreadResult,
  type HitReport,
  type OrderDoc,
  type OrderLine,
  type OrderRow,
  type PlanDoc,
} from "@report/core";
import { cloudApi, CloudError, demoApi, demoWorkApi, floorApi, login, logout, session, tabletKey, workApi, workerKey, workerUrl, type Api, type Kind } from "./data";
import { Worker } from "./Worker";
import { finalImage, qrImage, qrSvg, saveImage, shareImage, weekImage, type ImgRow } from "./image";

/** 빵 이름 — 이름이 바뀌기 전 날짜(11-01 까지)는 옛 이름 아래에 (변경명칭:새 이름) (2026-10-25 사장님, core breadNames.ts) */
function BreadName({ name, date }: { name: string; date: string }) {
  const label = breadLabel(name, date);
  const i = label.indexOf(" (변경명칭:");
  if (i < 0) return <>{name}</>;
  return (
    <>
      {label.slice(0, i)}
      <small className="rename">{label.slice(i + 1)}</small>
    </>
  );
}

export function App() {
  if (__DEMO__) return <Demo />;
  // 근무자 화면 (…/w/<키>/ — 태블릿과 같은 키, 2026-10-22) · 예전 현장 태블릿 주소(…/d1/<키>/)는 이 화면의 베이커리로 (합침)
  const tk = tabletKey();
  const wk = workerKey() || tk;
  if (wk) return <Worker api={workApi(wk)} bakery={(back) => <Floor api={floorApi(wk)} onBack={back} />} start={tk ? "bakery" : "home"} />;
  return <ManagerGate />;
}

/** 체험판 — 주소 끝 #d1 이면 태블릿 화면 · #w 면 근무자 화면 */
function Demo() {
  const api = useMemo(() => demoApi(), []);
  const work = useMemo(() => demoWorkApi(), []);
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const f = () => setHash(location.hash);
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
  return (
    <>
      <div className="demo-bar">
        체험판 · 가짜 자료 · <a href="#">D 매니저</a> · <a href="#d1">D-1 현장 태블릿</a> · <a href="#w">근무자 화면</a>
      </div>
      {hash === "#d1" || hash === "#w" ? (
        <Worker key={hash} api={work} bakery={(back) => <Floor api={api} onBack={back} />} start={hash === "#d1" ? "bakery" : "home"} />
      ) : (
        <Manager api={api} who="체험 매니저" board="demo" onLogout={() => {}} />
      )}
    </>
  );
}

/* ---------- 로그인 ---------- */
function ManagerGate() {
  const [s, setS] = useState(session());
  if (!s) return <Login onDone={() => setS(session())} />;
  return (
    <Manager
      api={cloudApi(s.board, true)}
      who={s.name}
      board={s.board}
      onLogout={() => {
        logout();
        setS(null);
      }}
    />
  );
}

function Login({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const go = async () => {
    setBusy(true);
    setErr("");
    try {
      await login(email, pw, name);
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="login">
      <h1>🥐 베이커리 작업지시</h1>
      <p className="hint">매니저 계정으로 한 번만 로그인하면 이 폰에 남습니다.</p>
      <label>
        이름 (확정한 사람으로 남음)
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 김매니저" />
      </label>
      <label>
        이메일
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" />
      </label>
      <label>
        비밀번호
        <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" onKeyDown={(e) => e.key === "Enter" && go()} />
      </label>
      {err && <p className="error">{err}</p>}
      <button className="primary big" onClick={go} disabled={busy || !email || !pw}>
        {busy ? "로그인 중…" : "로그인"}
      </button>
    </main>
  );
}

/* ---------- D 매니저 ---------- */
type Tab = "week" | "final" | "order" | "result" | "outlook" | "tablet";
/** 큰 화면 둘 — 3일 뒤 최종 확정(매일, 처음 열면 이 화면) · 다음 주 잠정 확정(목요일) */
const TABS: [Tab, string][] = [
  ["final", "최종 확정 · 날짜별"],
  ["week", "다음 주 잠정 확정"],
];
/** 그 밖 (작게) */
const MORE: [Tab, string][] = [
  ["order", "오늘·내일 명령서"],
  ["result", "결과"],
  ["outlook", "1~4주 전망"],
  ["tablet", "현장 주소 · QR"],
];

function useDay(api: Api, date: string) {
  const [plan, setPlan] = useState<PlanDoc | null>(null);
  const [order, setOrder] = useState<OrderDoc | null>(null);
  const [err, setErr] = useState("");
  const [loaded, setLoaded] = useState(false);
  const load = useCallback(async () => {
    setLoaded(false);
    try {
      const [p, o] = await Promise.all([api.plan(date), api.order(date)]);
      setPlan(visiblePlan(p, nowKst()));
      setOrder(o);
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoaded(true);
    }
  }, [api, date]);
  useEffect(() => {
    void load();
  }, [load]);
  return { plan, order, setOrder, err, loaded, reload: load };
}

/** 다가오는 주 (다음 주 월요일) — 그 주 계획은 목요일 아침 6시부터 보임 */
function comingMonday(today: string): string {
  const thisMon = addDays(today, -((weekday(today) + 6) % 7));
  return addDays(thisMon, 7);
}

function Manager({ api, who, board, onLogout }: { api: Api; who: string; board: string; onLogout: () => void }) {
  const [tab, setTab] = useState<Tab>("final");
  const today = nowKst().date;
  return (
    <div className="app">
      <header className="top">
        <div>
          <h1>🥐 베이커리 작업지시</h1>
          <span className="sub">
            {shortLabel(today)} · {who}
          </span>
        </div>
        {api.kind === "cloud" && (
          <button className="ghost small" onClick={() => confirm("로그아웃할까요?") && onLogout()}>
            로그아웃
          </button>
        )}
      </header>
      <nav className="tabs two">
        {TABS.map(([k, label]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </nav>
      <nav className="more">
        {MORE.map(([k, label]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </nav>
      {tab === "week" && <WeekView api={api} today={today} who={who} />}
      {tab === "final" && <FinalView api={api} today={today} who={who} />}
      {tab === "order" && <OrderView api={api} />}
      {tab === "result" && <Result api={api} today={today} />}
      {tab === "outlook" && <OutlookView api={api} monday={comingMonday(today)} />}
      {tab === "tablet" && <TabletKeyView api={api} />}
    </div>
  );
}

const dayChip = (d: string) => `${WEEKDAY_KO[weekday(d)]} ${Number(d.slice(8, 10))}`;

/** 최종 확정 — 처음엔 3일 뒤, 날짜를 골라 지난 날 · 오늘 · 내일 수량도 보고 고침 (2026-11-01 사장님 — 최종 당일 갑자기 줄일 수 있어서)
    발표된 마지막 날(이번 주 일요일 · 목요일 아침 6시부터는 다음 주 일요일)까지 넘겨 봄 — 3일 뒤보다 먼 날은 잠정 확정 화면 (2026-12-21 사장님) */
function FinalView({ api, today, who }: { api: Api; today: string; who: string }) {
  const last = addDays(today, FINAL_LEAD);
  const until = announcedUntil(nowKst());
  const [date, setDate] = useState(last);
  const go = (d: string) => setDate(d > until ? until : d);
  const quick: [string, string][] = [
    [addDays(today, -1), "어제"],
    [today, "오늘"],
    [addDays(today, 1), "내일"],
    [last, "3일 뒤"],
    ...(until > last ? ([[until, "일요일"]] as [string, string][]) : []),
  ];
  return (
    <main className="content">
      <div className="week-nav">
        <button className="ghost small" onClick={() => go(addDays(date, -1))} aria-label="전날">
          ‹
        </button>
        <input type="date" className="day-pick" value={date} max={until} onChange={(e) => e.target.value && go(e.target.value)} aria-label="날짜 고르기" />
        <button className="ghost small" onClick={() => go(addDays(date, 1))} disabled={date >= until} aria-label="다음 날">
          ›
        </button>
      </div>
      <div className={`chips ${quick.length > 4 ? "five" : "four"}`}>
        {quick.map(([d, label]) => (
          <button key={label} className={d === date ? "on" : ""} onClick={() => go(d)}>
            {label} {Number(d.slice(8, 10))}
          </button>
        ))}
      </div>
      {/* 생산한 날(그날 아침 6시 뒤 · 지난 날)은 생산 수량을 바꾸지 않고 폐기(생산실패) · 추가 수량을 적음 (2026-11-04 · 12-13 사장님 — 11-01 에 만든 '생산한 날 수량 바꾸기'를 바꿈) */}
      {date > last ? (
        <>
          <p className="muted small">
            {shortLabel(date)} 은 아직 잠정입니다 — 최종안은 {shortLabel(addDays(date, -FINAL_LEAD))} 15시에 나오고, 그 전까지 잠정 확정을 고칠 수 있습니다.
          </p>
          <Confirm key={date} api={api} date={date} kind="provisional" who={who} inner />
        </>
      ) : productionStarted(date, nowKst()) ? (
        <FailEntry key={date} api={api} date={date} who={who} />
      ) : (
        <Confirm key={date} api={api} date={date} kind="final" who={who} inner />
      )}
    </main>
  );
}

/** 생산한 날 기입 — 폐기(생산실패) · 추가 생산 (2026-12-13 사장님: 칸을 늘리지 않고 폐기 · 추가를 골라 −/+ 수량) */
type Mark = "fail" | "extra";
const MARKS: [Mark, string, string][] = [
  ["fail", "− 폐기", "굽다가 상품성이 떨어져 판매 전에 버린 것"],
  ["extra", "+ 추가", "작업지시보다 더 구운 것"],
];
/** 추가 생산 한 번에 적을 수 있는 수 (현장 기입함과 같은 끝) */
const EXTRA_MAX = 999;

/**
 * 생산한 날(그날 아침 6시 뒤 · 지난 날) 기입 — 작업지시 수량(확정, 없으면 자동)은 그대로 두고 칸 하나에 [− 폐기 / + 추가]를 골라 적음
 * 폐기(생산실패) = 굽다가 상품성이 떨어져 판매 전에 버린 것 (2026-11-04) · 추가 = 작업지시보다 더 구운 것 (2026-12-13) — 저장은 따로(fail · extra)
 * 제빵 매니저가 15 ~ 17시에 적은 수량이 그날 최종 생산(작업지시 + 추가) → 마감 자료(판매)와 견줌 · 현장 명령서 · 보고 앱에 바로
 */
function FailEntry({ api, date, who }: { api: Api; date: string; who: string }) {
  const { plan, order, setOrder, err, loaded } = useDay(api, date);
  // 지금 적는 쪽 — 위의 [− 폐기 / + 추가] (적던 수량은 바꿔도 남음)
  const [mark, setMark] = useState<Mark>("fail");
  // 적는 중인 수량 — 키 = "fail:빵" · "extra:빵"
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  // 그날 작업지시(확정, 없으면 자동) — 현장 명령서 · 보고 앱과 같은 수량
  const rows = sortBread(orderRows(plan, order, { date: "9999-12-31", time: "00:00" }).filter((r) => (r.qty || 0) > 0));
  const ordered = (name: string) => rows.find((r) => r.name === name)?.qty || 0;
  const saved: Record<Mark, Record<string, OrderLine>> = { fail: order?.fail || {}, extra: order?.extra || {} };
  const key = (m: Mark, name: string) => `${m}:${name}`;
  const filled = (m: Mark, name: string) => (edit[key(m, name)] ?? "") !== "";
  const qtyOf = (m: Mark, name: string) => (filled(m, name) ? Math.max(0, Math.round(Number(edit[key(m, name)]) || 0)) : saved[m][name]?.qty || 0);
  const save = async (names: string[], label: string) => {
    const parts: Record<Mark, Record<string, number>> = { fail: {}, extra: {} };
    for (const n of names) for (const [m] of MARKS) if (filled(m, n)) parts[m][n] = qtyOf(m, n);
    const lineCount = Object.keys(parts.fail).length + Object.keys(parts.extra).length;
    if (!lineCount) return setMsg("폐기 · 추가 수량을 적어 주세요.");
    const big = Object.keys(parts.extra).filter((n) => parts.extra[n] > EXTRA_MAX);
    if (big.length) return setMsg(`추가는 ${EXTRA_MAX}개까지 적을 수 있습니다 — ${big.map((n) => breadLabel(n, date)).join(" · ")}`);
    // 폐기는 그날 최종 생산(작업지시 + 추가)까지
    const over = names.filter((n) => n in parts.fail || n in parts.extra).filter((n) => qtyOf("fail", n) > ordered(n) + qtyOf("extra", n));
    if (over.length) return setMsg(`폐기를 최종 생산(지시 + 추가)보다 많이 적을 수 없습니다 — ${over.map((n) => `${breadLabel(n, date)} 최종 ${ordered(n) + qtyOf("extra", n)}개`).join(" · ")}`);
    setBusy(label);
    setMsg("");
    try {
      // 폐기 · 추가를 따로 저장 (각각 문서를 새로 읽어 그 줄만 더해 씀 — 다른 빵 줄은 그대로)
      let next = order;
      for (const [m] of MARKS) if (Object.keys(parts[m]).length) next = await api.confirm(date, m, parts[m], who);
      setOrder(next);
      setEdit((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !names.some((n) => k === key("fail", n) || k === key("extra", n)))));
      setMsg(`${label === "all" ? "적은 빵 모두" : breadLabel(label, date)} 폐기 · 추가 수량을 저장했습니다.`);
    } catch (e) {
      setMsg((e as CloudError).message);
    } finally {
      setBusy(null);
    }
  };
  // '당일 변경' = 생산날 아침 6시 뒤 수량이 최종안과 달라진 빵만
  const changedAt = dayChanged(plan, order, date);
  // 합계는 판매용 빵만 (키친용 모닝빵은 따로)
  const sale = rows.filter((r) => !isKitchenBread(r.name));
  const orderSum = sale.reduce((a, r) => a + (r.qty || 0), 0);
  const extraSum = sale.reduce((a, r) => a + qtyOf("extra", r.name), 0);
  const failSum = sale.reduce((a, r) => a + qtyOf("fail", r.name), 0);
  const anyFilled = rows.some((r) => filled("fail", r.name) || filled("extra", r.name));
  const [from, to] = DAY_FINAL_TIME.map((t) => Number(t.slice(0, 2)) - 12);
  return (
    <section style={{ display: "grid", gap: 10 }}>
      <section className="sticky">
        <div className="sticky-head">
          <b>{shortLabel(date)} 폐기 · 추가 기입</b>
          <span className="warn">
            오후 {from} ~ {to}시에 적은 수량 = 그날 최종 생산
          </span>
        </div>
        <div className="sticky-sub">
          지시 <b>{count(orderSum, "개")}</b> + 추가 <b>{count(extraSum, "개")}</b> = 최종 생산 <b>{count(orderSum + extraSum, "개")}</b> · 폐기 <b>{count(failSum, "개")}</b> → 판매 시작 <b>{count(orderSum + extraSum - failSum, "개")}</b>
          {rows.some((r) => isKitchenBread(r.name)) && " (키친용 모닝빵 따로)"} · 마감 자료(판매)와 견줘 남음 · 폐기를 셈 · 현장 명령서 · 보고 앱에 바로 들어감
        </div>
        <div className="mark-pick" role="radiogroup" aria-label="적을 것 고르기">
          {MARKS.map(([m, label, why]) => (
            <button key={m} role="radio" aria-checked={mark === m} className={`${m}${mark === m ? " on" : ""}`} onClick={() => setMark(m)}>
              <b>{label}</b>
              <small>{why}</small>
            </button>
          ))}
        </div>
        <button className="primary big" disabled={!!busy || !anyFilled} onClick={() => save(rows.map((r) => r.name), "all")}>
          {busy === "all" ? "저장 중…" : "적은 폐기 · 추가 수량 모두 저장"}
        </button>
        {msg && <p className="msg">{msg}</p>}
      </section>
      {err && <p className="error box">{err}</p>}
      {loaded && !err && !rows.length && <p className="empty box">이날은 작업지시가 없습니다.</p>}
      {rows.length > 0 && (
        <div className={`rows pick-${mark}`}>
          <div className="row head">
            <span>제품명</span>
            <span className="num">지시</span>
            <span className="num">{mark === "fail" ? "− 폐기" : "+ 추가"}</span>
            <span />
          </div>
          {rows.map((r) => {
            const f = saved.fail[r.name];
            const x = saved.extra[r.name];
            const s = saved[mark][r.name];
            const v = edit[key(mark, r.name)];
            const pending = filled("fail", r.name) || filled("extra", r.name);
            const fin = (r.qty || 0) + qtyOf("extra", r.name);
            const fail = qtyOf("fail", r.name);
            const changed = changedAt.get(r.name);
            return (
              <div key={r.name} className={`row${f?.qty || x?.qty ? " done" : ""}`}>
                <span className="name">
                  <BreadName name={r.name} date={date} />
                  {isKitchenBread(r.name) && <small className="kitchen-tag"> 판매용 아님 · 플래터용</small>}
                  {changed && <small className="day-change"> 당일 변경 {changed}</small>}
                  {fail > 0 && <small className="mark-fail"> 폐기 {fail}</small>}
                  {qtyOf("extra", r.name) > 0 && <small className="mark-extra"> 추가 {qtyOf("extra", r.name)}</small>}
                  {(fail > 0 || fin !== (r.qty || 0)) && <small className="muted"> → 판매 시작 {Math.max(0, fin - fail)}개</small>}
                  {f?.by === FAIL_BY_FLOOR && !filled("fail", r.name) && <small className="muted"> · 폐기는 현장에서 적음 {dayChangeAt(f, date) || ""}</small>}
                </span>
                <span className="num">{r.qty}</span>
                <input
                  className={`num ${mark}`}
                  inputMode="numeric"
                  value={v ?? (s?.qty ? String(s.qty) : "")}
                  placeholder="0"
                  onChange={(e) => setEdit({ ...edit, [key(mark, r.name)]: e.target.value.replace(/[^0-9]/g, "") })}
                  aria-label={`${r.name} ${mark === "fail" ? "폐기" : "추가"} 수량`}
                />
                <button className={s && !pending ? "ok" : "primary"} disabled={!!busy || !pending} onClick={() => save([r.name], r.name)}>
                  {busy === r.name ? "…" : s && !pending ? `✓ ${s.qty}` : "저장"}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** 주간 잠정 — 다음 주 월 ~ 일, 요일을 골라 빵마다 잠정 확정 */
function WeekView({ api, today, who }: { api: Api; today: string; who: string }) {
  const [monday, setMonday] = useState(comingMonday(today));
  const dates = weekDates(addDays(monday, -4));
  const [pick, setPick] = useState(dates[0]);
  useEffect(() => setPick(weekDates(addDays(monday, -4))[0]), [monday]);
  const thursday = weekPlanDay(monday);
  const [imgBusy, setImgBusy] = useState(false);
  const [imgMsg, setImgMsg] = useState("");
  // 7일 표 전체를 그림 한 장으로 — 잠정 확정 수량, 안 한 빵은 계획 수량에 • 표시
  const shareWeek = async () => {
    setImgBusy(true);
    setImgMsg("");
    try {
      const docs = await Promise.all(dates.map(async (d) => ({ d, p: visiblePlan(await api.plan(d), nowKst()), o: await api.order(d) })));
      if (!docs.some((x) => x.p?.week)) throw new Error("이 주 계획이 아직 없습니다.");
      const tot = new Map<string, number>();
      for (const { p, o } of docs) {
        for (const it of p?.week ? withKitchen(p.week.items, p.date) : []) tot.set(it.name, (tot.get(it.name) || 0) + (o?.provisional[it.name]?.qty ?? it.qty));
        for (const [n, l] of Object.entries(o?.provisional || {})) if (!tot.has(n)) tot.set(n, l.qty);
      }
      // 7일 모두 0 개(기입 안 한 새 빵 등)는 그림에서 뺌
      const keys = sortBread([...tot.keys()].filter((n) => (tot.get(n) || 0) > 0), (n) => n);
      // 그림에는 표기 이름 (11-01 까지 옛 이름 (변경명칭:새 이름)) — 수량은 원래 이름으로 찾음
      const keyOf = new Map(keys.map((n) => [breadLabel(n, dates[0]), n]));
      const names = [...keyOf.keys()];
      const get = (d: string, label: string) => {
        const n = keyOf.get(label)!;
        const x = docs.find((y) => y.d === d)!;
        const c = x.o?.provisional[n];
        if (c) return { qty: c.qty, pending: false };
        const w = x.p?.week ? withKitchen(x.p.week.items, d).find((i) => i.name === n) : undefined;
        return w ? { qty: w.qty, pending: true } : null;
      };
      const b = await weekImage(dates, names, get, who);
      setImgMsg(await shareImage(b, `잠정생산_${dates[0]}.png`, "다음 주 잠정 생산"));
    } catch (e) {
      setImgMsg((e as Error).message);
    } finally {
      setImgBusy(false);
    }
  };
  return (
    <main className="content">
      <div className="week-nav">
        <button className="ghost small" onClick={() => setMonday(addDays(monday, -7))} aria-label="지난주">
          ‹
        </button>
        <b>
          {Number(monday.slice(5, 7))}/{Number(monday.slice(8, 10))} ~ {Number(dates[6].slice(5, 7))}/{Number(dates[6].slice(8, 10))} 주간
        </b>
        <button className="ghost small" onClick={() => setMonday(addDays(monday, 7))} disabled={monday >= comingMonday(today)} aria-label="다음 주">
          ›
        </button>
      </div>
      <p className="muted center">
        {shortLabel(thursday)} 아침 {WEEK_PLAN_TIME.replace(/^0/, "")} 계획 · {CONFIRM_DEADLINE} 전에 잠정 확정 (안 하면 계획 수량 그대로 잠정)
      </p>
      <div className="chips">
        {dates.map((d) => (
          <button key={d} className={d === pick ? "on" : ""} onClick={() => setPick(d)}>
            {dayChip(d)}
          </button>
        ))}
      </div>
      <button className="ghost img-btn" disabled={imgBusy} onClick={shareWeek}>
        {imgBusy ? "그리는 중…" : "📷 잠정 확정 7일 표 이미지로 카톡 보내기"}
      </button>
      {imgMsg && <p className="msg center">{imgMsg}</p>}
      <Confirm key={pick} api={api} date={pick} kind="provisional" who={who} weekDays={dates} />
    </main>
  );
}

/**
 * 확정 표 — 빵마다 [제품명 · 지시 · 수정 칸 · 확정], 맨 위에 붙는 [일괄 확정]
 * kind = provisional(주간 잠정, 목요일) · final(3일 뒤 최종, 매일)
 */
function Confirm({ api, date, kind, who, weekDays, inner }: { api: Api; date: string; kind: Kind; who: string; weekDays?: string[]; inner?: boolean }) {
  const { plan, order, setOrder, err, loaded } = useDay(api, date);
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const now = nowKst();
  const step = kind === "final" ? plan?.final : plan?.week;
  const due = kind === "final" ? addDays(date, -FINAL_LEAD) : plan?.week?.madeOn || weekPlanDay(date);
  const after = (d: string) => now.date > d || (now.date === d && now.time >= CONFIRM_DEADLINE);
  const late = after(due);
  // 최종 마감(3일 전 18시)이 지난 날의 잠정 확정은 효과가 없어 막음
  // 생산한 날(그날 아침 6시 뒤)은 이 화면 대신 생산 실패 기입(FailEntry) — 2026-11-04 사장님 (11-01 ~ 11-04 에는 여기서 생산 수량을 바꿨음, 그 기록의 '당일 변경'은 그대로 보임)
  const locked = kind === "provisional" && after(addDays(date, -FINAL_LEAD));
  const done = order?.[kind] || {};
  const prov = order?.provisional || {};
  // 사장님 표 순서 (2026-10-22, core BREAD_ORDER)
  // 키친용 모닝빵(판매용 아님 · 시그니처 플래터용)을 맨 위에 — 계획이 있는 날만 (2026-11-04 사장님)
  const rows = sortBread(step ? withKitchen(step.items, date, kind === "final" ? prov[KITCHEN_BREAD]?.qty : null) : []);
  // 수정 칸에 수량을 적었는지
  const filled = (name: string) => (edit[name] ?? "") !== "";
  // 고친 수량도 만드는 단위로 (몽블랑 5개 · 10-26 부터 시나몬롤 10개 · 우유모닝빵 2개 올림)
  const valueOf = (name: string, q: number) => {
    const v = edit[name];
    if (v != null && v !== "") return snapUnit(name, Number(v) || 0, undefined, undefined, date);
    return done[name]?.qty ?? q;
  };
  const save = async (asked: Record<string, number>, label: string) => {
    // 만드는 단위로 올라가거나(몽블랑은 5개 단위 가까운 수로) 바뀐 수량은 알려 줌 (우유모닝빵 2개 · 팥앙금샌드 4개 · 시나몬롤 10개 단위 — 5를 넣으면 6, 2026-11-04 사장님이 폰에서 헷갈림)
    const up = Object.entries(asked)
      .filter(([k, q]) => (edit[k] ?? "") !== "" && Number(edit[k]) !== q)
      .map(([k, q]) => `${breadLabel(k, date)} ${Number(edit[k])}개 → ${q}개`);
    const upText = up.length ? ` 만드는 단위에 맞춤: ${up.join(" · ")}` : "";
    const clear = () => setEdit((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !(k in asked))));
    const lines = asked;
    setBusy(label);
    setMsg("");
    try {
      const o = await api.confirm(date, kind, lines, who);
      setOrder(o);
      clear();
      setMsg(`${label === "all" ? "일괄" : label} ${kind === "final" ? "최종 확정" : "잠정 확정"} 했습니다.${upText}`);
    } catch (e) {
      setMsg((e as CloudError).message);
    } finally {
      setBusy(null);
    }
  };
  // 7일 모두 일괄 잠정 확정 — 고친 칸이 없는 날은 계획 수량 그대로
  const saveWeek = async () => {
    if (!weekDays || !confirm("7일 모두 계획 수량으로 잠정 확정할까요? (이미 잠정 확정한 빵은 그 수량 그대로)")) return;
    setBusy("week");
    setMsg("");
    try {
      let n = 0;
      for (const d of weekDays) {
        if (after(addDays(d, -FINAL_LEAD))) continue;
        const [raw, o] = await Promise.all([api.plan(d), api.order(d)]);
        const p = visiblePlan(raw, nowKst());
        if (!p?.week) continue;
        const have = o?.provisional || {};
        // 새 빵(매니저 기입)은 수량을 적은 것만 — 0 개로 잠정 확정되지 않게
        const lines = Object.fromEntries(p.week.items.filter((i) => !have[i.name] && !(i.manual && !(d === date && filled(i.name)))).map((i) => [i.name, d === date ? valueOf(i.name, i.qty) : i.qty]));
        if (Object.keys(lines).length) {
          const saved = await api.confirm(d, "provisional", lines, who);
          if (d === date) setOrder(saved);
          n++;
        }
      }
      setMsg(`${n}일 잠정 확정 했습니다.`);
    } catch (e) {
      setMsg((e as CloudError).message);
    } finally {
      setBusy(null);
    }
  };
  // 최종 확정 목록 전체를 그림 한 장으로 (확정 안 한 빵은 최종안 수량에 • 표시)
  const shareFinal = async () => {
    setBusy("img");
    try {
      const list: ImgRow[] = rows.map((r) => ({ name: breadLabel(r.name, date), qty: done[r.name]?.qty ?? r.qty, pending: !done[r.name] })).filter((r) => r.qty > 0);
      const b = await finalImage(date, list, who);
      setMsg(await shareImage(b, `최종생산_${date}.png`, `${shortLabel(date)} 최종 생산 지시`));
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const confirmedN = rows.filter((r) => done[r.name]).length;
  // 새 빵(매니저 기입) 중 아직 수량을 안 적은 것
  const needInput = rows.filter((r) => r.manual && !done[r.name] && !filled(r.name)).length;
  // 합계는 판매용 빵만 (키친용 모닝빵은 따로)
  const total = rows.reduce((a, r) => a + (isKitchenBread(r.name) ? 0 : valueOf(r.name, r.qty)), 0);
  const kitchenNow = rows.find((r) => isKitchenBread(r.name));
  return (
    <section className={kind === "final" && !inner ? "content" : ""} style={kind === "final" && !inner ? undefined : { display: "grid", gap: 10 }}>
      <section className="sticky">
        <div className="sticky-head">
          <b>
            {shortLabel(date)} {kind === "final" ? "최종 확정" : "잠정 확정"}
          </b>
          <span className={late ? "warn" : "muted"}>
            {locked
              ? "최종 확정 단계로 넘어간 날 — 최종 확정 탭에서"
              : late
                ? kind === "final"
                  ? "마감 지남 — 확정 안 한 빵은 최종안 그대로"
                  : "마감 지남 — 안 한 빵은 계획 수량 그대로 잠정"
                : `${shortLabel(due)} ${CONFIRM_DEADLINE} 전에`}
          </span>
        </div>
        {step && (
          <div className="sticky-sub">
            예상 손님 {count(step.visitors, "명")} · {step.kind} · 날씨 {step.weather} · 합계 <b>{count(total, "개")}</b>
            {kitchenNow && ` (키친용 모닝빵 ${valueOf(kitchenNow.name, kitchenNow.qty)}개 따로)`} · {kind === "final" ? "확정" : "잠정"} {confirmedN}/{rows.length}
            {kind === "final" && step.rainUp && <b className="rain-up"> · 비 예보 {WEEKDAY_KO[weekday(date)]}요일 — 예정 수량 × {Math.round(step.rainUp * 100)}%</b>}
            {step.boost && <b className="rain-up"> · 생산 늘림 — 작년 추세 × {Math.round(step.boost * 100)}%</b>}
            {step.band && <b className="rain-up"> · 평일 하루 {step.band[0]} ~ {step.band[1]}개 안으로</b>}
            {/* 11-09 계획부터 — 하루 목표 (월 270 → 금 320 · 토 800 · 일 750, 2026-11-05 사장님) */}
            {step.target != null && (
              <b className="rain-up">
                {" "}
                · 하루 목표 {step.target}개 맞춤 (추세 그대로면 {step.trendTotal}개) · 할인 · 폐기 많던 빵은 조금 줄임
              </b>
            )}
            {/* 11-16 계획부터 — 반반 규칙 (2026-11-10 사장님, breadBinary.ts) */}
            {step.binary && (
              <b className="rain-up">
                {" "}
                · 반반 규칙 — {step.binary.lastDay ? `지난 같은 요일(${Number(step.binary.lastDay.slice(5, 7))}/${Number(step.binary.lastDay.slice(8, 10))})` : "지난 같은 요일"} 판매(정가 + 할인 반)와 추세의 가운데
              </b>
            )}
            {/* 특별한 날 — 작년 같은 때 배수 × 올해 견줄 날 수요 (2026-12-21 사장님, breadSpecial.ts) */}
            {step.special && (
              <b className="rain-up">
                {" "}
                · 특별한 날 — 작년 {Number(step.special.ly.slice(5, 7))}/{Number(step.special.ly.slice(8, 10))} 판매 {step.special.lySold}개 ÷ 작년 견줄 날 평균 {step.special.lyBaseAvg}개 = {(step.special.raw ?? step.special.factor).toFixed(2)}배
                {step.special.kids
                  ? step.special.kids.mode === "persist"
                    ? ` · 방학이 작년보다 길게 이어짐 (평일 키즈 평소보다 올해 +${Math.round(step.special.kids.ty)}명 · 작년 같은 때 +${Math.round(step.special.kids.ly)}명) → ${step.special.factor.toFixed(2)}배`
                    : ` · 방학 따라가기 (평일 키즈 평소보다 올해 +${Math.round(step.special.kids.ty)}명 · 작년 같은 때 +${Math.round(step.special.kids.ly)}명 → 늘어난 몫 × ${step.special.kids.g.toFixed(2)}) = ${step.special.factor.toFixed(2)}배`
                  : step.special.adj
                    ? ` · 방학 보정 × ${step.special.adj.k.toFixed(2)} (성탄 전 한 주 평일 손님 올해 ${step.special.adj.ty.toFixed(2)}배 · 작년 ${step.special.adj.ly.toFixed(2)}배) = ${step.special.factor.toFixed(2)}배`
                    : ""}{" "}
                × 올해 견줄 날({step.special.base.map((d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`).join(" · ")}) 수요
                {step.special.final?.applied
                  ? ` · 최종안 때 키즈 다시 봄 (올해 +${Math.round(step.special.final.ty)}명 · 작년 +${Math.round(step.special.final.ly)}명) → 수량 × ${step.special.final.scale.toFixed(2)}`
                  : ""}
                {step.special.at ? ` · ${Number(step.special.at.slice(5, 7))}/${Number(step.special.at.slice(8, 10))} 다시 발표` : ""}
              </b>
            )}
            {/* 기온 미세 조정 — 예보 최고 28도 이상 · 15도 이하면 반반 결과 × 110% (2026-11-10 사장님) */}
            {kind !== "final" && step.temp && (
              <b className="rain-up">
                {" "}
                ·{" "}
                {step.temp.pending
                  ? "기온 예보 기다림 (목요일 낮에 채움)"
                  : step.temp.up
                    ? `기온 조정 × 110% — 예보 최고 ${step.temp.max}도 (${step.temp.why === "더움" ? "더운 날" : "추운 날"})`
                    : `기온 조정 없음 — 예보 최고 ${step.temp.max}도`}
              </b>
            )}
            {/* 두 가지 계획 중 이번 주에 쓴 쪽 — 지난 7일 견주기 결과 (2026-11-05 사장님) */}
            {step.mode && (
              <b className="rain-up" title={step.mode.why}>
                {" "}
                · 이번 주 평일 {step.mode.평일} · 휴일 {step.mode.휴일} 계획{step.mode.drop?.length ? ` · 조정 뺀 빵 ${step.mode.drop.join(", ")}` : ""}
              </b>
            )}
          </div>
        )}
        {step?.trust && (
          <div className={`trust ${step.trust.level === "높음" ? "hi" : step.trust.level === "보통" ? "mid" : "lo"}`}>
            {/* 11-09 계획부터 — 같은 요일 추세 (지난 4주 실적 · 작년 추세선), 날씨가 급격히 바뀌면 매니저가 보고 조정 */}
            예측 신뢰도 <b>{step.trust.level}</b> — {step.trust.why}
            {step.trust.level !== "높음" && " · 수량을 살펴 조정해 주세요"}
          </div>
        )}
        {needInput > 0 && <div className="need-input">새 빵 {needInput}가지 — 처음 판 지 2주가 안 돼 예측하지 않습니다 (판매가 2주 쌓인 뒤 발표부터 판매 기록으로 어림). 매니저 회의에서 정한 수량을 적어 주세요.</div>}
        <button className="primary big" disabled={!rows.length || !!busy || locked} onClick={() => save(Object.fromEntries(rows.filter((r) => !r.manual || done[r.name] || filled(r.name)).map((r) => [r.name, valueOf(r.name, r.qty)])), "all")}>
          {busy === "all" ? "확정 중…" : kind === "final" ? "이 날 일괄 최종 확정" : "이 날 일괄 잠정 확정"}
        </button>
        {weekDays && (
          <button className="ghost" disabled={!!busy} onClick={saveWeek}>
            {busy === "week" ? "확정 중…" : "7일 모두 일괄 잠정 확정"}
          </button>
        )}
        {kind === "final" && rows.length > 0 && (
          <button className="ghost" disabled={!!busy} onClick={shareFinal}>
            📷 최종 확정 목록 이미지로 카톡 보내기
          </button>
        )}
        {msg && <p className="msg">{msg}</p>}
      </section>
      {err && <p className="error box">{err}</p>}
      {loaded && !err && !step && (
        <p className="empty box">{kind === "final" ? `${shortLabel(date)} 최종안은 ${shortLabel(addDays(date, -FINAL_LEAD))} 15시에 나옵니다 (주간 계획이 있는 날만).` : `이 주 계획은 ${shortLabel(weekPlanDay(date))} 아침 6시에 나옵니다.`}</p>
      )}
      {rows.length > 0 && (
        <div className="rows">
          <div className={`row head${kind === "final" ? " fin" : ""}`}>
            <span>제품명</span>
            {kind === "final" && <span className="num">잠정</span>}
            <span className="num">{kind === "final" ? "최종안" : "계획"}</span>
            <span className="num">수정</span>
            <span />
          </div>
          {rows.map((r) => {
            const c = done[r.name];
            const v = edit[r.name];
            // 적은 수가 만드는 단위로 올라가면 확정 전에 보여 줌 (예: 우유모닝빵 5 → 6)
            const typed = v != null && v !== "" ? Number(v) : null;
            const snapped = typed == null ? null : valueOf(r.name, r.qty);
            // 범위(±10%)도 만드는 단위로 고를 수 있는 수만 (우유모닝빵 6 의 5~7 → 6)
            const ru = roundUpUnit(r.name, date);
            const lo = r.lo == null ? null : ru > 1 ? Math.ceil(r.lo / ru) * ru : r.lo;
            const hi = r.hi == null ? null : ru > 1 ? Math.floor(r.hi / ru) * ru : r.hi;
            return (
              <div key={r.name} className={`row${c ? " done" : ""}${kind === "final" ? " fin" : ""}`}>
                <span className="name">
                  <BreadName name={r.name} date={date} />
                  {r.manual && <small className="manual-tag"> 새 빵 — 매니저 기입</small>}
                  {r.est && <small className="manual-tag"> 새 빵 — 판 날 실적 · 작년 추세로 (고칠 수 있음)</small>}
                  {r.slow && <small className="kitchen-tag"> 할인 · 폐기 많아 조금 줄임</small>}
                  {kind !== "final" && step?.binary && r.trend != null && !r.est && !r.manual && <small className="unit"> {r.last != null ? `지난 ${num1(r.last)} · 추세 ${r.trend}` : `지난 같은 요일 판매 없음 · 추세 ${r.trend} 그대로`}{step.temp?.up && r.bin != null ? ` · 반반 ${r.bin} × 110%` : ""}</small>}
                  {isKitchenBread(r.name) && <small className="kitchen-tag"> 판매용 아님 · 시그니처 플래터용 (평일 {KITCHEN_QTY.평일} · 휴일 {KITCHEN_QTY.휴일}개 기준)</small>}
                  {kind === "final" && dayChangeAt(c, date) && <small className="day-change"> 당일 변경 {dayChangeAt(c, date)}</small>}
                  {planUnit(r.name, date) > 1 && <small className="unit"> {planUnit(r.name, date)}개 단위</small>}
                  {lo != null && hi != null && lo <= hi && (
                    <small className="muted">
                      {" "}
                      {lo === hi ? lo : `${lo}~${hi}`}
                    </small>
                  )}
                  {typed != null && snapped !== typed && (
                    <small className="snap-note">
                      {" "}
                      {typed}개 → {snapped}개로 확정 ({planUnit(r.name, date)}개 단위{snapped! > typed ? "로 올림" : "에 맞춤"})
                    </small>
                  )}
                </span>
                {kind === "final" && <span className="num muted">{prov[r.name]?.qty ?? (r.manual ? "—" : isKitchenBread(r.name) ? r.qty : plan?.week?.items.find((i) => i.name === r.name)?.qty ?? "—")}</span>}
                <span className="num">{r.manual && !r.qty ? "기입" : r.qty}</span>
                <input
                  className="num"
                  inputMode="numeric"
                  disabled={locked}
                  value={v ?? (c && c.qty !== r.qty ? String(c.qty) : "")}
                  placeholder={r.manual && !c ? "기입" : String(c?.qty ?? r.qty)}
                  onChange={(e) => setEdit({ ...edit, [r.name]: e.target.value.replace(/[^0-9]/g, "") })}
                  aria-label={`${r.name} 수량 수정`}
                />
                <button className={c && v == null ? "ok" : "primary"} disabled={!!busy || locked || (!!r.manual && !c && !filled(r.name))} onClick={() => save({ [r.name]: valueOf(r.name, r.qty) }, r.name)}>
                  {busy === r.name ? "…" : c && v == null ? `✓ ${c.qty}` : "확정"}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** 소수 한 자리까지 (지난 판매 = 정가 + 할인 × 0.5 라 7.5 처럼 나올 수 있음) */
const num1 = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));
const pct = (r: number | null) => (r == null ? "—" : `${Math.round(r * 1000) / 10}%`);

/** 발표 적중률 (11-16 계획부터, 2026-11-10 사장님) — 목요일 발표 때 지난주 목 ~ 일(2주 전 발표) + 이번 주 월 ~ 수(1주 전 발표) */
function HitView({ hit }: { hit: HitReport }) {
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
  return (
    <section className="card">
      <h2>
        발표 적중률 <b>{pct(hit.rate)}</b>
      </h2>
      <p className="muted">
        {md(hit.from)} ~ {md(hit.to)} · 목요일에 발표한 수량 대 실제 판매 수요(정가 + 할인 반) · 적중률 = 1 − 어긋남 ÷ 수요 · 100% 에 다가가도록 매주 반반 규칙으로 고침
      </p>
      <table>
        <thead>
          <tr>
            <th>날</th>
            <th className="num">발표</th>
            <th className="num">수요</th>
            <th className="num">적중</th>
          </tr>
        </thead>
        <tbody>
          {hit.days.map((d) => (
            <tr key={d.date}>
              <td>
                {md(d.date)}({WEEKDAY_KO[weekday(d.date)]}) <small className="muted">{md(d.madeOn)} 발표</small>
              </td>
              <td className="num">{num1(d.plan)}</td>
              <td className="num">{num1(d.demand)}</td>
              <td className="num">{pct(d.rate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {hit.breads.length > 0 && (
        <>
          <p className="muted">많이 어긋난 빵 (7일 합)</p>
          <table>
            <thead>
              <tr>
                <th>빵</th>
                <th className="num">발표</th>
                <th className="num">수요</th>
                <th className="num">어긋남</th>
              </tr>
            </thead>
            <tbody>
              {hit.breads.map((b) => (
                <tr key={b.name}>
                  <td>{b.name}</td>
                  <td className="num">{num1(b.plan)}</td>
                  <td className="num">{num1(b.demand)}</td>
                  <td className="num">{num1(b.miss)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

/** 1 ~ 4주차 평일 · 휴일 하루 생산 개수 (주간 계획 월요일 문서) */
function OutlookView({ api, monday }: { api: Api; monday: string }) {
  const next = useDay(api, monday);
  const cur = useDay(api, addDays(monday, -7));
  const plan = next.plan?.outlook ? next.plan : cur.plan;
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
  return (
    <main className="content">
      <section className="card">
        <h2>앞으로 1~4주 하루 생산 개수</h2>
        <p className="muted">평일 · 휴일 하루 평균 (날씨는 모름으로 셈) — 인원 · 재료 계획용 · 목요일 아침 6시에 새로 셈</p>
        {(next.err || cur.err) && <p className="error">{next.err || cur.err}</p>}
        {next.loaded && cur.loaded && !plan?.outlook && <p className="empty">아직 없습니다 — 목요일 아침 6시 주간 계획과 함께 나옵니다.</p>}
        {plan?.outlook && (
          <table>
            <thead>
              <tr>
                <th>주차</th>
                <th>기간</th>
                <th className="num">평일</th>
                <th className="num">휴일</th>
              </tr>
            </thead>
            <tbody>
              {plan.outlook.map((w) => (
                <tr key={w.week}>
                  <td>{w.week}주차</td>
                  <td>
                    {md(w.from)} ~ {md(w.to)}
                  </td>
                  <td className="num">{w.weekday == null ? "—" : count(w.weekday, "개")}</td>
                  <td className="num">{w.holiday == null ? "—" : count(w.holiday, "개")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {(next.plan?.hit ?? cur.plan?.hit) && <HitView hit={(next.plan?.hit ?? cur.plan?.hit)!} />}
    </main>
  );
}

async function share(text: string, title: string): Promise<string> {
  try {
    if (navigator.share) {
      await navigator.share({ title, text });
      return "";
    }
  } catch (e) {
    if ((e as Error).name === "AbortError") return "";
  }
  try {
    await navigator.clipboard.writeText(text);
    return "복사했습니다 — 카톡 대화창에 붙여 넣어 주세요.";
  } catch {
    return "보내기를 못 했습니다. 글을 길게 눌러 복사해 주세요.";
  }
}

/** 명령서 — 오늘 생산 · 내일 준비 (현장 태블릿과 같은 두 날, 아침 6시 기준) */
function OrderView({ api }: { api: Api }) {
  const [d0, d1] = displayDays(nowKst());
  const a = useDay(api, d0);
  const b = useDay(api, d1);
  const [msg, setMsg] = useState("");
  const now = nowKst();
  const ra = sortBread(orderRows(a.plan, a.order, now));
  const rb = sortBread(orderRows(b.plan, b.order, now));
  const text = [orderText(d0, ra, "오늘 생산"), orderText(d1, rb, "내일 준비")].join("\n\n");
  return (
    <main className="content">
      {[
        { d: d0, rows: ra, s: a, label: "오늘 생산" },
        { d: d1, rows: rb, s: b, label: "내일 준비" },
      ].map(({ d, rows, s, label }) => (
        <section key={d} className="card">
          <h2>
            {label} · {shortLabel(d)}
          </h2>
          {s.err && <p className="error">{s.err}</p>}
          {s.loaded && !rows.length && !s.err && <p className="empty">작업지시가 없는 날입니다.</p>}
          <OrderList rows={rows} date={d} big={false} />
        </section>
      ))}
      <section className="card">
        <pre className="share-text">{text}</pre>
        <button className="primary big" disabled={!ra.length && !rb.length} onClick={async () => setMsg(await share(text, "생산 명령서"))}>
          카톡으로 보내기
        </button>
        {msg && <p className="msg">{msg}</p>}
      </section>
    </main>
  );
}

function OrderList({ rows, date, big }: { rows: OrderRow[]; date: string; big: boolean }) {
  const list = rows.filter((r) => r.state === "확정 전" || (r.qty || 0) > 0);
  if (!list.length) return null;
  // 키친용 모닝빵은 판매용이 아니라 합계에 안 넣음
  const total = list.reduce((a, r) => a + (isKitchenBread(r.name) ? 0 : r.qty || 0), 0);
  return (
    <div className={`order${big ? " big" : ""}`}>
      {list.map((r) => (
        <div key={r.name} className={`order-row s-${r.state === "확정" ? "ok" : r.state === "자동" ? "auto" : "wait"}`}>
          <span className="name">
            <BreadName name={r.name} date={date} />
            {isKitchenBread(r.name) && <small className="kitchen-tag"> 판매용 아님</small>}
          </span>
          <span className="qty">{r.qty == null ? "—" : `${r.qty}개`}</span>
          <span className="state">{r.state}</span>
        </div>
      ))}
      <div className="order-row total">
        <span className="name">합계</span>
        <span className="qty">{count(total, "개")}</span>
        <span className="state" />
      </div>
    </div>
  );
}

/* ---------- D-1 현장 태블릿 — 아침 6시부터: 제품명 · 오늘 생산 · 생산실패 · 내일 생산준비 · 3일 뒤(잠정) 한 표 ----------
   날짜를 넘겨 지난 날 · 앞날 수량도 봄 (읽기만 — 고치는 것은 매니저 앱, 2026-11-01 사장님) · 생산날 아침 6시 뒤 바뀐 수량에 '변경'
   생산실패 = 첫 칸 날에 매니저가 적은 생산 실패 수량 (2026-11-04 사장님 — 4 · 5일 뒤 칸은 빼고 이 칸을 넣음) */
/** 태블릿 칸 — 고른 날 · 다음 날 · 3일 뒤 (칸 이름 · 최종 여부는 오늘 기준: floorLabel · floorFinal) */
const FLOOR_COLS = [0, 1, 2];
/** 앞으로는 발표된 마지막 날(이번 주 일요일 · 목요일 아침 6시부터 다음 주 일요일)이 마지막 칸에 올 때까지 넘김 — 적어도 3일 뒤 (2026-12-21 사장님) */
const floorAhead = (today: string) => Math.max(FINAL_LEAD, Math.round((Date.parse(announcedUntil(nowKst())) - Date.parse(today)) / 864e5) - (FLOOR_COLS.length - 1));

function Floor({ api, onBack }: { api: Api; onBack?: () => void }) {
  const [tick, setTick] = useState(0);
  // 1분마다 날짜 넘김 확인, 5분마다 자료 새로
  const [now, setNow] = useState(nowKst());
  useEffect(() => {
    const t = setInterval(() => setNow(nowKst()), 60_000);
    const r = setInterval(() => setTick((n) => n + 1), 300_000);
    return () => {
      clearInterval(t);
      clearInterval(r);
    };
  }, []);
  const [d0] = displayDays(now);
  // 날짜 넘기기 — 오늘에서 며칠 (지난 날은 −)
  const [shift, setShift] = useState(0);
  const base = addDays(d0, shift);
  // 위쪽 고정(엑셀 틀 고정처럼) — 제목 높이 · 잠정 안내 줄 높이를 재서 칸 이름 줄이 그 밑에 붙게 (글자가 줄바꿈되면 높이가 바뀌어 다시 잼)
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const set = () => {
      const fh = el.querySelector("header.top")?.getBoundingClientRect().height ?? 0;
      const nh = el.querySelector(".floor-table .note-row")?.getBoundingClientRect().height ?? 0;
      // 아래로 내림 — 고정된 줄 사이에 틈이 보이지 않게
      el.style.setProperty("--fh", `${Math.floor(fh)}px`);
      el.style.setProperty("--nh", `${Math.floor(nh)}px`);
    };
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div className="app floor" ref={root}>
      <header className="top">
        {onBack && (
          <button className="ghost back" onClick={onBack} aria-label="뒤로">
            ‹ 뒤로
          </button>
        )}
        <h1>🥐 생산 명령서 · {shortLabel(base)}</h1>
        <span className="sub">5분마다 새로 고침 · 아침 6시에 날이 바뀜</span>
      </header>
      <div className="floor-nav">
        <button className="ghost" onClick={() => setShift(shift - 1)} aria-label="전날">
          ‹ 전날
        </button>
        {shift !== 0 ? (
          <button className="primary" onClick={() => setShift(0)}>
            오늘로
          </button>
        ) : (
          <b>오늘</b>
        )}
        <button className="ghost" onClick={() => setShift(shift + 1)} disabled={shift >= floorAhead(d0)} aria-label="다음 날">
          다음 날 ›
        </button>
      </div>
      {shift !== 0 && <p className="floor-other">{shift < 0 ? `지난 날 (${shortLabel(base)}) 수량을 보는 중입니다` : `${shortLabel(base)} 부터 보는 중입니다`} — 오늘 생산은 [오늘로]</p>}
      {/* 5분마다 숫자만 새로 받음 — 표를 다시 그리지 않아 적던 생산실패 수량이 지워지지 않게 */}
      <FloorTable key={base} api={api} start={base} today={d0} tick={tick} />
    </div>
  );
}

/** start = 첫 칸 날짜(고른 날) · today = 오늘 (칸 이름 · 최종 여부 기준) · tick = 새로 받기 */
function FloorTable({ api, start, today, tick }: { api: Api; start: string; today: string; tick: number }) {
  const dates = FLOOR_COLS.map((off) => addDays(start, off));
  const fin = dates.map((d) => floorFinal(d, today));
  const [cols, setCols] = useState<Map<string, number>[] | null>(null);
  // 생산날 아침 6시 뒤 바뀐 빵 (날짜마다 새 이름)
  const [chg, setChg] = useState<Set<string>[]>([]);
  // 첫 칸 날의 생산 실패 수량 (새 이름)
  const [fails, setFails] = useState<Map<string, number>>(new Map());
  // 첫 칸 날 매니저가 적은 추가 생산 (새 이름 — 오늘 생산 칸에 '+추가', 2026-12-13)
  const [extras, setExtras] = useState<Map<string, number>>(new Map());
  // 첫 칸 날 계획 이름 (새 이름 → 그날 이름 — 기입함에는 그날 이름으로 적음)
  const [orig0, setOrig0] = useState<Map<string, string>>(new Map());
  // 생산실패 적기 — 생산한 작업자가 현장에서 바로 (2026-11-04 사장님) · 그날 아침 6시 뒤 ~ 다음 날
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [toast, setToast] = useState("");
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 5000);
    return () => clearTimeout(t);
  }, [toast]);
  const canFail = !!api.saveFail && failOpen(dates[0], nowKst());
  const [err, setErr] = useState("");
  useEffect(() => {
    let live = true;
    const now = nowKst();
    Promise.all(dates.map(async (d) => ({ d, plan: await api.plan(d), order: await api.order(d) })))
      .then((all) => {
        if (!live) return;
        // 오늘 · 내일 · 지난 날 = 만들(만든) 수량, 3 ~ 5일 뒤 = 지금까지 정해진 수량(없으면 주간 계획 수량)
        // 이름이 바뀐 빵은 새 이름 한 줄로 (11-01 인절미팥빵 · 11-02 저당팥빵이 두 줄로 나뉘지 않게 — 2026-10-25)
        setCols(all.map(({ plan, order }, i) => new Map(orderRows(plan, order, now).map((r) => [breadNewName(r.name), (fin[i] ? r.qty : (r.qty ?? r.week)) ?? 0]).filter(([, q]) => (q as number) > 0) as [string, number][])));
        // '변경' = 생산날 아침 6시 뒤 수량이 최종안과 달라진 빵만 (같은 수량 일괄 확정은 아님)
        setChg(all.map(({ d, plan, order }) => new Set([...dayChanged(plan, order, d).keys()].map(breadNewName))));
        setFails(failQty(all[0].order, true));
        setExtras(extraQty(all[0].order, true));
        setOrig0(new Map(orderRows(all[0].plan, all[0].order, now).map((r) => [breadNewName(r.name), r.name])));
      })
      .catch((e) => live && setErr((e as Error).message));
    return () => {
      live = false;
    };
  }, [api, start, today, tick]);
  const saveFail = async (n: string) => {
    const q = Math.max(0, Math.round(Number(edit[n]) || 0));
    // 생산실패는 그날 최종 생산(작업지시 + 매니저가 적은 추가)까지
    const made = (cols?.[0].get(n) ?? 0) + (extras.get(n) ?? 0);
    if (q > made) return setToast(`${n} — 오늘 생산 ${made}개보다 많이 적을 수 없습니다`);
    setBusy(n);
    try {
      const o = await api.saveFail!(dates[0], orig0.get(n) ?? n, q);
      setFails(failQty(o, true));
      setEdit(({ [n]: _, ...rest }) => rest);
      setToast(`${n} 생산실패 ${q}개 저장했습니다`);
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  if (err) return <p className="error box floor-msg">{err}</p>;
  if (!cols) return <p className="muted center">불러오는 중…</p>;
  const names = sortBread([...new Set(cols.flatMap((m) => [...m.keys()]))], (n) => n);
  if (!names.length) return <p className="empty box floor-msg">작업지시가 없는 날입니다.</p>;
  const cell = (i: number, n: string) => (
    <>
      {cols[i].get(n) ?? "—"}
      {chg[i]?.has(n) && <small className="chg">변경</small>}
      {i === 0 && extras.get(n) ? <small className="extra">+추가 {extras.get(n)}</small> : null}
    </>
  );
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))} (${WEEKDAY_KO[weekday(d)]})`;
  // 합계는 판매용 빵만 (키친용 모닝빵은 뺌)
  const sum = (i: number) => names.reduce((a, n) => a + (isKitchenBread(n) ? 0 : cols[i].get(n) ?? 0), 0);
  const failSum = names.reduce((a, n) => a + (isKitchenBread(n) ? 0 : fails.get(n) ?? 0), 0);
  const extraSum = names.reduce((a, n) => a + (isKitchenBread(n) ? 0 : extras.get(n) ?? 0), 0);
  return (
    <div className="floor-wrap">
      <table className="floor-table">
        <thead>
          <tr className="note-row">
            <th colSpan={FLOOR_COLS.length + 2} className="tentative-note">
              3일 뒤 이후의 생산수량은 소폭 변경 될 수 있습니다.{chg.some((x) => x.size) ? " · '변경' = 그날 아침 6시 뒤에 바뀐 수량" : ""}
            </th>
          </tr>
          <tr>
            <th className="hl hl-top hl-left">제품명</th>
            <th className="num hl hl-top hl-right">
              {floorLabel(dates[0], today)}
              <small>{md(dates[0])}</small>
            </th>
            <th className="num fail-col">
              생산실패
              <small>{canFail ? "버린 수량 적고 저장" : "버린 수량"}</small>
            </th>
            {dates.slice(1).map((d, i) => (
              <th key={d} className={`num${fin[i + 1] ? "" : " tentative"}`}>
                {floorLabel(d, today)}
                <small>{md(d)}</small>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {names.map((n, r) => (
            <tr key={n}>
              <td className={`hl hl-left${r === names.length - 1 ? " hl-bottom" : ""}`}>
                <BreadName name={breadNameOn(n, dates[0])} date={dates[0]} />
                {isKitchenBread(n) && <small className="kitchen-tag"> 판매용 아님 · 플래터용</small>}
              </td>
              <td className={`num today hl hl-right${r === names.length - 1 ? " hl-bottom" : ""}`}>{cell(0, n)}</td>
              <td className="num fail-col">
                {canFail && (cols[0].get(n) ?? 0) + (extras.get(n) ?? 0) > 0 ? (
                  <span className="fail-edit">
                    <input
                      inputMode="numeric"
                      value={edit[n] ?? (fails.get(n) ? String(fails.get(n)) : "")}
                      placeholder="0"
                      onChange={(e) => setEdit({ ...edit, [n]: e.target.value.replace(/[^0-9]/g, "") })}
                      aria-label={`${n} 생산실패 수량`}
                    />
                    <button className={fails.has(n) && edit[n] == null ? "ok" : "primary"} disabled={!!busy || (edit[n] ?? "") === ""} onClick={() => saveFail(n)}>
                      {busy === n ? "…" : fails.has(n) && edit[n] == null ? "✓" : "저장"}
                    </button>
                  </span>
                ) : (
                  fails.get(n) || ""
                )}
              </td>
              {dates.slice(1).map((d, i) => (
                <td key={d} className={`num${fin[i + 1] ? "" : " tentative"}`}>
                  {cell(i + 1, n)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>합계</td>
            {dates.map((d, i) => (
              <Fragment key={d}>
                <td className={`num${fin[i] ? "" : " tentative"}`}>
                  {sum(i)}
                  {i === 0 && extraSum ? <small className="extra">+추가 {extraSum}</small> : null}
                </td>
                {i === 0 && <td className="num fail-col">{failSum || ""}</td>}
              </Fragment>
            ))}
          </tr>
        </tfoot>
      </table>
      {toast && (
        <div className="floor-toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

/** 지난 날 결과 — 빵별 생산(확정 · 자동) · 판매 · 50% 할인 · 폐기 (다음 날 아침 9시 10분 수집 뒤 채워짐, 그날 15시 계획의 보정에 쓰임) */
function Result({ api, today }: { api: Api; today: string }) {
  const [date, setDate] = useState(addDays(today, -1));
  const [rows, setRows] = useState<BreadResult[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let live = true;
    setRows(null);
    setErr("");
    Promise.all([api.plan(date), api.order(date), api.report(date)])
      .then(([p, o, r]) => {
        if (!live) return;
        setRows(r ? sortBread(dayResult(new Board([r]), date, p, o)) : []);
      })
      .catch((e) => live && setErr((e as Error).message));
    return () => {
      live = false;
    };
  }, [api, date]);
  const sum = (k: "made" | "sold" | "half" | "waste" | "fail" | "extra") => (rows || []).reduce((a, r) => a + (r[k] || 0), 0);
  // 추가 생산을 적기 시작한 날부터 — 기입한 최종 생산(지시 + 추가 − 폐기)보다 더 팔린 빵 (2026-12-13)
  const overOn = date >= EXTRA_FROM;
  const known = (rows || []).some((r) => r.made != null);
  return (
    <main className="content">
      <section className="card">
        <div className="day-nav">
          <button className="ghost small" onClick={() => setDate(addDays(date, -1))} aria-label="전날">
            ‹
          </button>
          <h2>{shortLabel(date)} 결과</h2>
          <button className="ghost small" onClick={() => setDate(addDays(date, 1))} disabled={date >= addDays(today, -1)} aria-label="다음 날">
            ›
          </button>
        </div>
        <p className="muted">
          생산 = 생산 명령 수량 + 추가(생산한 날 매니저 기입), 더 팔렸으면 판매만큼 · 실패 = 굽다가 버린 것 · 폐기 = 생산 − 실패 − 판매(남은 빵은 모두 폐기){overOn ? " · '더 팔림' = 기입한 최종 생산보다 더 팔린 빵 (추가 기입이 빠졌는지 확인)" : ""} · 50% 할인 = 저녁 8시 30분 뒤 반값 판매 · 다음 날 아침 9시 10분 실적 수집 뒤 채워짐. 다음 {stepGroup(date) === "공휴일" ? "공휴일" : `${stepGroup(date)}요일`} 수량
          {date >= SELL_OUT_RULE_FROM
            ? ` (매진 목표 저녁 ${Number(SELL_OUT_TARGET.slice(0, 2)) - 12}시 ${SELL_OUT_TARGET.slice(3)}분): 그 전에 다 팔림 +1 · 그 뒤 다 팔림 그대로 · 폐기 −1 (몽블랑은 5개 단위)`
            : ": 할인 없이 매진 +1 · 할인 있으며 매진 그대로 · 폐기 −1 (몽블랑은 5개 단위)"}
        </p>
        {err && <p className="error">{err}</p>}
        {rows && !rows.length && <p className="empty">이날 실적이 아직 없습니다.</p>}
        {rows && rows.length > 0 && (
          <table>
            <thead>
              <tr>
                <th>제품명</th>
                <th className="num">생산</th>
                <th className="num">실패</th>
                <th className="num">판매</th>
                <th className="num">50%</th>
                <th className="num">폐기</th>
                <th className="num">다음</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name}>
                  <td>
                    <BreadName name={r.name} date={date} />
                    {r.made != null && r.made - (r.fail || 0) > 0 && r.sold >= r.made - (r.fail || 0) && (r.soldOut || r.last) && <span className="sold-out">다 팔림{r.last ? ` ${r.last}` : ""}</span>}
                    {overOn && r.over ? <span className="over">{r.over}개 더 팔림</span> : null}
                  </td>
                  <td className="num">
                    {r.made == null ? "—" : producedOf(r)}
                    {r.extra ? <small className="mark-extra"> 추가 {r.extra}</small> : null}
                  </td>
                  <td className="num">{r.fail || ""}</td>
                  <td className="num">{r.sold}</td>
                  <td className="num">{r.half || ""}</td>
                  <td className="num">
                    {r.waste == null ? "—" : r.waste || ""}
                    {r.platter ? <small className="muted"> +플래터 {r.platter}</small> : null}
                  </td>
                  <td className={`num step${stepOf(r, date) ? (stepOf(r, date)! > 0 ? " up" : " down") : ""}`}>{stepOf(r, date) == null ? "—" : stepOf(r, date)! > 0 ? "+1" : stepOf(r, date)! < 0 ? "−1" : "그대로"}</td>
                </tr>
              ))}
              <tr className="sum">
                <td>합계</td>
                <td className="num">
                  {known ? (rows || []).reduce((a, r) => a + (r.made == null ? 0 : producedOf(r)), 0) : "—"}
                  {sum("extra") ? <small className="mark-extra"> 추가 {sum("extra")}</small> : null}
                </td>
                <td className="num">{sum("fail") || ""}</td>
                <td className="num">{sum("sold")}</td>
                <td className="num">{sum("half")}</td>
                <td className="num">{known ? sum("waste") : "—"}</td>
                <td />
              </tr>
            </tbody>
          </table>
        )}
        {rows && rows.length > 0 && !known && <p className="muted">이날은 작업지시 전이라 생산 · 폐기를 모릅니다.</p>}
      </section>
    </main>
  );
}

/** 현장 주소 — 주소 뒤 키 번호를 정하고 바꿈. 바꾸면 예전 주소 · 붙여 둔 QR 은 바로 막힘 (직원이 바뀌었을 때)
    근무자 화면(…/w/<키>/ — 베이커리 생산 명령서 · 키친) 하나로 합침 (2026-10-22 사장님). 예전 현장 태블릿 주소(…/d1/<키>/)도 그 화면 베이커리로 열림
    매장 한 곳에 QR 을 붙여 근무자만 찍어 봄 — 공유 · 보내기 기능은 두지 않음 */
function TabletKeyView({ api }: { api: Api }) {
  const [key, setKey] = useState<string | null>(null);
  const [admin, setAdmin] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (!api.floorKey) return setKey("");
    api.floorKey().then((k) => setKey(k), (e) => setMsg((e as Error).message));
    api.isAdmin?.().then(setAdmin, () => setAdmin(false));
  }, [api]);
  const url = key ? workerUrl(key) : "";
  const save = async () => {
    if (!api.setFloorKey) return;
    if (!validFloorKey(input)) return setMsg("키 번호는 숫자 4 ~ 12자리로 적어 주세요.");
    if (key && !confirm(`키 번호를 ${input} 로 바꿀까요?\n지금 주소와 붙여 둔 QR 은 바로 막히고, QR 을 새로 뽑아 붙여야 합니다.`)) return;
    setBusy(true);
    setMsg("");
    try {
      const k = await api.setFloorKey(input);
      setKey(k);
      setInput("");
      setMsg("저장했습니다. 아래 새 QR 을 뽑아 붙여 주세요 (예전 QR 은 막혔어요).");
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="content">
      <section className="card">
        <h2>현장 주소 · QR</h2>
        <p className="muted">로그인 없이 근무자가 봅니다 — 🥐 베이커리(오늘 생산 · 내일 준비) · 🥩 키친(재방문 이벤트 돈까스 예정 · 판매 개수). 수량만, 매출 금액 없음. QR 을 뽑아 매장 한 곳에 붙여 두면 필요한 사람만 찍어서 봅니다.</p>
        {key == null ? (
          <p className="muted">불러오는 중…</p>
        ) : key ? (
          <>
            <div className="url-box">{url}</div>
            {/* QR — 근무자가 폰 카메라로 찍으면 바로 열림 */}
            <div className="qr-box" dangerouslySetInnerHTML={{ __html: qrSvg(url) }} aria-label="현장 주소 QR" />
            <div className="btn-row">
              <button
                className="primary"
                onClick={async () => {
                  try {
                    // 체험판 QR 은 가짜 주소라 열리지 않음 — 뽑아 붙이지 않게 그림에 크게 적음
                    saveImage(
                      __DEMO__
                        ? await qrImage(url, "체험판 · 붙이지 마세요", "가짜 주소라 열리지 않아요 · 진짜 QR 은 매니저 앱에서")
                        : await qrImage(url, "현장 · 베이커리 · 키친", "근무자 전용 · 휴대폰 카메라로 찍으면 열려요"),
                      __DEMO__ ? "체험판_QR_붙이지마세요.png" : "현장_QR.png",
                    );
                    setMsg("QR 그림을 내려받았습니다 — 뽑아서 붙여 주세요.");
                  } catch (e) {
                    setMsg((e as Error).message);
                  }
                }}
              >
                QR 그림 저장 (뽑아서 붙이기)
              </button>
              <button
                className="ghost"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(url);
                    setMsg("주소를 복사했습니다 (태블릿에서 열 때).");
                  } catch {
                    setMsg("복사가 안 되면 주소를 길게 눌러 복사해 주세요.");
                  }
                }}
              >
                주소 복사
              </button>
            </div>
            <p className="muted small">예전 현장 태블릿 주소(…/d1/{key}/)로 열어도 이 화면의 베이커리가 열립니다.</p>
          </>
        ) : (
          <p className="warn">{admin ? "아직 키 번호가 없습니다 — 아래에 숫자를 정해 저장하면 현장 주소 · QR 이 생깁니다." : "아직 키 번호가 없습니다 — 운영자가 정하면 현장 주소 · QR 이 생깁니다."}</p>
        )}
      </section>
      {api.setFloorKey && admin && (
        <section className="card">
          <h2>{key ? "키 번호 바꾸기" : "키 번호 정하기"}</h2>
          <div className="key-row">
            <input inputMode="numeric" value={input} placeholder="숫자 4 ~ 12자리" onChange={(e) => setInput(e.target.value.replace(/[^0-9]/g, "").slice(0, 12))} aria-label="새 키 번호" />
            <button className="primary" disabled={busy || !input} onClick={save}>
              {busy ? "저장 중…" : key ? "바꾸기" : "저장"}
            </button>
          </div>
          <p className="muted">짧은 번호는 남이 짐작하기 쉬우니, 외부에 알려졌다 싶으면 바로 바꾸고 QR 을 새로 붙여 주세요.</p>
        </section>
      )}
      {msg && <p className="msg center">{msg}</p>}
    </main>
  );
}

/* 매출 보고 앱 (B) — 설치한 폰 누구나 봄 (로그인 없음)
   첫 화면: 달력 띠 + 대시보드 → 상자를 누르면 상세 → 뒤로(폰의 뒤로 버튼도 됨) */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDays, applySettings, Board, cashBook, cashOnDay, closedDayAt, dashboard, dayStage, deskPending, kidsBand, LIVE_SHOW_FROM, liveReport, liveShowToday, liveStale, mergeLive, msUntilKst, settlements, todayKst, withDeskEvents, type CashPart, type DayReport, type LiveDoc, type LiveKind } from "@report/core";
import { LiveCtx, LiveNote, type LiveState } from "./ui/Live";
import { useData } from "./data/useData";
import { CalendarStrip } from "./ui/CalendarStrip";
import { Home, type View } from "./screens/Home";
import { SectorDetail } from "./screens/SectorDetail";
import { MonthDetail, YearDetail } from "./screens/CumDetail";
import { KidsBarsDetail, KidsPeopleDetail, NaverDetail } from "./screens/KidsDetail";
import { LogScreen } from "./screens/LogScreen";
import { InstallBanner } from "./ui/InstallBanner";
import { CashDetail } from "./screens/CashDetail";
import { BankDetail } from "./screens/BankDetail";
import { bankViewOf, LIVE_BANK_FROM, type BankView } from "./data/bank";
import { SettleDetail } from "./screens/SettleDetail";
import { VisitorsDetail } from "./screens/VisitorsDetail";
import { DayDetail } from "./screens/DayDetail";
import { KidsLive } from "./screens/KidsLive";
import { RevisitStudyScreen } from "./screens/RevisitStudy";

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <main className="center">
      <div className="card notice">
        <h1>{title}</h1>
        <p className="sub">{text}</p>
      </div>
    </main>
  );
}

export function App() {
  const d = useData();
  // 오늘 마감 전 영업정보 — 오늘 · 어제 live 문서를 검사해 통과한 칸만, 확정 칸이 없는 자리에 (폰 저장소에는 쌓지 않음)
  const lives = useMemo(() => {
    const m = new Map<string, ReturnType<typeof liveReport> & { provisional: LiveKind[]; merged: DayReport }>();
    const confirmed = new Map(d.reports.map((r) => [r.date, r]));
    for (const [date, doc] of Object.entries(d.live)) {
      if (!doc) continue;
      const lr = liveReport(doc, date);
      const merged = mergeLive(confirmed.get(date), lr.report);
      m.set(date, { ...lr, provisional: merged.provisional || [], merged });
    }
    return m;
  }, [d.live, d.reports]);
  // 볼 수 있는 마지막 날 — 확정은 전날 자료가 다음 날 오전 10시부터 (5분마다 다시 봄). 마감 전 영업정보가 있으면 오늘(아침 10시 전에는 어제)까지
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5 * 60_000);
    return () => clearInterval(t);
  }, []);
  // 아침 9시 55분 — 오늘(마감 전) 화면으로 바로 넘어가게 (5분마다 보는 것과 따로 그 시각에 맞춤)
  useEffect(() => {
    const t = setTimeout(() => setNow(Date.now()), msUntilKst(LIVE_SHOW_FROM, new Date(now)) + 1000);
    return () => clearTimeout(t);
  }, [now]);
  // 마지막 마감일 — 밤 22:00 뒤 그날 마감 자료(확정 카페 · 키즈 · 네이버)가 다 들어오면 오늘 · 자정 뒤 아침 10시 전에도 어제 자료가 다 있으면 어제
  //   (2026-12-31 사장님 '어. 그렇게 해줘' — 그룹웨어 영업마감정보와 같게: 그날을 마감 정보로 · 기타(자판기 · 네컷 · 주차) 포함 · 비교 보임)
  const closed = useMemo(() => {
    const byDate = new Map(d.reports.map((r) => [r.date, r]));
    return closedDayAt(new Date(now), (k) => {
      const r = byDate.get(k);
      return !!(r?.cafe && r?.kids && r?.naver);
    });
  }, [d.reports, now]);
  const reports = useMemo(() => {
    // 키즈 이벤트 무료입장 = max(POS 0원 상품, 통합데스크 이벤트 입장 수) — 통합데스크 2.1~ 매일 20:00 (2026-10-21 사장님)
    const m = new Map(d.reports.map((r) => [r.date, r]));
    for (const [date, l] of lives) if (l.provisional.length) m.set(date, l.merged);
    // 오늘(마감 전)은 자판기 · 네컷 · 주차를 넣지 않음 — 화면 위 안내처럼 다음 날 아침 그날 하루치로 (2026-11-18 사장님: 손으로 돌린
    // 나이스 수집이 오늘 새벽 매출을 오늘 칸에 넣어 '기타'에 잡혔음). 밤 마감으로 오늘이 마감이 되면 넣음 (2026-12-31)
    const today = todayKst(new Date(now));
    const t = m.get(today);
    if (t?.extra && today > closed) m.set(today, { ...t, extra: undefined });
    return withDeskEvents([...m.values()], d.deskEvents);
  }, [d.reports, lives, d.deskEvents, closed, now]);
  // 설정(기간 스티커 · 휴일)을 넣은 뒤 계산 — 설정이 바뀌면 다시
  const board = useMemo(() => {
    applySettings(d.settings);
    return new Board(reports);
  }, [reports, d.settings]);
  const present = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const [date, r] of board.byDate) m.set(date, new Set([r.cafe && "cafe", r.kids && "kids", r.naver && "naver"].filter(Boolean) as string[]));
    return m;
  }, [board]);
  const boardLatest = useMemo(() => board.latest(), [board]);
  const latest = boardLatest && boardLatest > closed ? closed : boardLatest;
  // 자금: 앞 보고의 금일 잔고를 이어서 계산
  const cashParts = useMemo(() => d.reports.map((r) => r.cash).filter((c): c is CashPart => !!c), [d.reports]);
  const book = useMemo(() => cashBook(cashParts), [cashParts]);
  const today = todayKst(new Date(now));
  // 오늘은 아침 9시 55분부터 (첫 집계 10:00 전에 미리, 2026-10-27 사장님) — 숫자가 아직 없어도 오늘 화면
  const liveTop = [today, addDays(today, -1)].find((k) => k > closed && (k === today ? liveShowToday(new Date(now)) || !!lives.get(k)?.report : !!lives.get(k)?.report || !!board.report(k)));
  const top = liveTop || latest;
  const [date, setDate] = useState<string>(top || closed);
  // 은행 칸 (2026-12-31 사장님) — 그날 live 문서의 bank 조각. 오늘 · 어제는 5분마다 받는 문서 그대로, 그 앞 날은 처음 볼 때 한 번 읽음 (폰에 안 쌓음)
  const [liveMore, setLiveMore] = useState<Record<string, { doc: LiveDoc | null; error?: string }>>({});
  const asked = useRef(new Set<string>());
  const bankFrom = __DEMO__ ? "2026-01-01" : LIVE_BANK_FROM;
  const wantLive = useCallback(
    (k: string) => {
      const t = todayKst();
      // 오늘 · 어제는 5분마다 받는 문서(syncLive)가 맡음 — 체험판은 그것이 없어 여기서
      if (k < bankFrom || k > t || (!__DEMO__ && k >= addDays(t, -1)) || k in d.live || asked.current.has(k)) return;
      asked.current.add(k);
      d.liveOn(k).then(
        (doc) => setLiveMore((m) => ({ ...m, [k]: { doc } })),
        (e) => setLiveMore((m) => ({ ...m, [k]: { doc: null, error: e instanceof Error ? e.message : String(e) } })),
      );
    },
    [d.live, d.liveOn, bankFrom],
  );
  const bankFor = useCallback(
    (k: string): BankView | undefined => {
      if (k < bankFrom || k > todayKst()) return undefined;
      return bankViewOf(k in d.live ? { doc: d.live[k] } : liveMore[k], k);
    },
    [d.live, liveMore, bankFrom],
  );
  // 주소 끝 #study = 재방문 자세히 분석 화면으로 바로 (키즈 포스 PC 에서 링크 하나로 열게, 2026-11-14 사장님)
  const [view, setView] = useState<View>(() => (location.hash === "#study" ? { name: "revisitStudy" } : { name: "home" }));
  const homeScroll = useRef(0);

  // 새 마감 자료 · 오늘 마감 전 영업정보가 오면 기준일을 그날로
  useEffect(() => {
    if (top) setDate(top);
  }, [top]);
  // 첫 화면에서 고른 날의 은행 칸 — 오늘 · 어제가 아니면 그날 문서를 한 번 읽음
  useEffect(() => wantLive(date), [date, wantLive]);

  // 폰의 뒤로 버튼 = 앱 안에서 뒤로
  useEffect(() => {
    const onPop = (e: PopStateEvent) => setView((e.state && e.state.view) || { name: "home" });
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  useEffect(() => {
    if (view.name === "home") requestAnimationFrame(() => window.scrollTo(0, homeScroll.current));
    else window.scrollTo(0, 0);
  }, [view]);

  const open = useCallback((v: View) => {
    homeScroll.current = window.scrollY;
    history.pushState({ view: v }, "");
    setView(v);
  }, []);
  const back = useCallback(() => {
    if (history.state && history.state.view) history.back();
    else setView({ name: "home" });
  }, []);

  if (d.phase === "setup") return <Notice title="설정이 필요합니다" text="클라우드 보관함 주소(VITE_FIREBASE_API_KEY · VITE_FIREBASE_PROJECT_ID)를 넣고 다시 만들어 주세요. docs/SETUP.md 참고." />;
  if (d.phase === "nokey") return <Notice title="설치 주소로 열어 주세요" text="받으신 설치 주소(…/b/열쇠/)로 열어야 매장 자료가 보입니다. 주소를 다시 확인해 주세요." />;

  const to = liveTop || closed;
  const lv = lives.get(date);
  // 밤 마감으로 마감이 된 오늘은 지난 날과 같게 (2026-12-31)
  const stage = date <= closed ? "closed" : dayStage(date, today);
  // 첫 화면 키즈 칸 (그룹웨어와 같게 — 2026-12-01 사장님): 오늘은 통합데스크 1분 현황으로 입장 전 예약까지 '예정 총 이용자수'
  const pending = stage === "live" ? deskPending(d.deskNaver, today, board.day(date).naver, new Date(now)) : null;
  const band = kidsBand(board, date, stage === "live", pending);
  // 오늘은 마감 전 · 어제가 아직 확정 전(아침 10시 전)이면 '확정 전' — 둘 다 비교(▲▼)를 숨김
  const liveState: LiveState | null =
    stage === "live" || date > closed
      ? {
          today: stage === "live",
          provisional: lv?.provisional || [],
          at: lv?.at || null,
          stale: stage === "live" && liveStale(lv?.at, new Date(now)),
          problems: lv?.problems || [],
          // 오늘 숫자를 받았는데 네이버만 없음(네이버 로그인 풀림 등) → 키즈 입장료가 모자라다고 알림
          naverMissing: stage === "live" && !!lv?.report && !board.report(date)?.naver,
        }
      : null;
  const from = board.first && board.first < addDays(to, -60) ? board.first : addDays(to, -60);
  const nav = { date, minDate: from, maxDate: to, onDate: setDate, onBack: back };
  // 휴일(보고 없음)은 가장 최근 잔액 그대로 · 입출금 0
  const cashDay = cashOnDay(book, cashParts, date);

  let body: JSX.Element | null = null;
  if (view.name === "day") body = <DayDetail board={board} weather={d.weather} {...nav} />;
  else if (view.name === "sector") body = <SectorDetail board={board} box={view.box} weather={d.weather} {...nav} />;
  // 누계 상세는 마감 전인 오늘을 빼고 어제까지 확정분으로
  else if (view.name === "month") body = <MonthDetail board={board} {...nav} date={liveState?.today ? addDays(date, -1) : date} />;
  else if (view.name === "year") body = <YearDetail board={board} {...nav} date={liveState?.today ? addDays(date, -1) : date} />;
  else if (view.name === "naver") body = <NaverDetail board={board} {...nav} onPeople={() => open({ name: "kidsPeople" })} />;
  // 키즈 입장객 비교 (2026-12-17 사장님) — 오늘 마감 전이면 일일은 지금까지 · 월간 · 누적은 어제까지
  else if (view.name === "kidsPeople") body = <KidsPeopleDetail board={board} {...nav} live={stage === "live"} pending={pending} />;
  else if (view.name === "revisitStudy") body = <RevisitStudyScreen board={board} revisitOk={d.deskOk} onBack={back} />;
  else if (view.name === "kids") body = <KidsBarsDetail board={board} k={view.key} {...nav} />;
  else if (view.name === "visitors") body = <VisitorsDetail board={board} {...nav} />;
  else if (view.name === "kidsLive") body = <KidsLive board={board} onBack={back} />;
  else if (view.name === "settle") body = <SettleDetail cashParts={cashParts} {...nav} />;
  else if (view.name === "cash") {
    const earlier = [...book.keys()].filter((k) => k <= date).sort().pop() || null;
    body = <CashDetail sum={cashDay?.sum} part={cashDay?.part} carriedFrom={cashDay?.carriedFrom || null} meta={cashDay?.carriedFrom ? undefined : board.report(date)?.meta?.cash} earlier={earlier !== date ? earlier : null} {...nav} />;
  } else if (view.name === "bank")
    // 은행 입출금 (2026-12-31 사장님) — 그 은행 입금 내역 · 출금 내역, 날짜를 넘기면 그날 live 문서를 한 번 읽음 (오늘 · 어제는 갖고 있는 것)
    body = <BankDetail bank={view.bank} view={bankFor} want={wantLive} {...nav} maxDate={today > to ? today : to} />;
  else if (view.name === "settings")
    body = <LogScreen board={board} latest={latest} onBack={back} />;
  if (body)
    return (
      <LiveCtx.Provider value={liveState}>
        <div className="app">{body}</div>
      </LiveCtx.Provider>
    );

  return (
    <LiveCtx.Provider value={liveState}>
      <div className="app">
        <InstallBanner />
        <header className="top">
          {/* 마지막 날(오늘 마감 전 · 확정 전 어제)을 고르면 날짜 띠 오른쪽 빈자리에 안내 다섯 줄 */}
          <CalendarStrip from={from} to={to} selected={date} present={present} latest={latest} onSelect={setDate} onSettings={() => open({ name: "settings" })} note={liveState && date === to ? <LiveNote /> : undefined} />
          {d.source === "demo" && <div className="demo-tag">체험판 · 가짜 자료</div>}
          {d.error && <div className="banner">{d.error}</div>}
        </header>
        <main className={`content${d.syncing ? " busy" : ""}`}>
          {d.phase === "loading" && !d.reports.length ? <p className="empty">자료를 받는 중입니다…</p> : <Home d={dashboard(board, date, liveState?.today ? { cumTo: addDays(date, -1) } : {})} open={open} weather={d.weather[date]} cash={cashDay?.sum} cashFrom={cashDay?.carriedFrom} settle={settlements(cashParts, `${date.slice(0, 4)}-01-01`, date)} surveys={d.surveys} revisitOk={d.deskOk} band={band} bank={bankFor(date)} />}
        </main>
      </div>
    </LiveCtx.Provider>
  );
}

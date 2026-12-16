/* 나이스 화면을 덮은 것 걷기 (2026-12-13 — 12일 밤 로그인 화면을 못 엶 · 13일 아침 단말기 칸 누르기가 5초를 넘김)
   가짜 통합거래조회 화면 + 공지 창(바탕 덮개 + 창) · 처리 중 표시 · 닫을 수 없는 창 — 진짜 크롬. 진짜 계정 · 번호 없음 */
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { blockedWhy, Nibs, NIBS_DOWN, NIBS_LOGIN, NIBS_MAIN } from "../src/nibs";

describe("막힌 까닭 한 줄", () => {
  it("Playwright 진행 기록에서 덮은 요소 줄을 꺼냄 · 숫자 가림", () => {
    const e = new Error(
      [
        "locator.click: Timeout 5000ms exceeded.",
        "Call log:",
        "  - waiting for locator('[id$=\"_body_sbx_CatIdS\"]').first()",
        "    - attempting click action",
        '    - <div class="w2modal" id="mf_modal_12345"></div> intercepts pointer events',
        "    - retrying click action",
      ].join("\n"),
    );
    const why = blockedWhy(e);
    expect(why).toMatch(/w2modal.*intercepts pointer events/);
    expect(why).not.toMatch(/12345/);
    expect(blockedWhy(new Error("locator.click: Timeout 5000ms exceeded."))).toBe("");
  });
  it("나이스 점검 · 작업 중 안내 글 (로그인 칸 대신 나올 때)", () => {
    for (const t of ["시스템 점검 중입니다", "서버 작업 중입니다", "서비스 이용 불가", "서비스 중단 안내", "일시 중지", "지금은 이용 시간이 아닙니다"]) expect(NIBS_DOWN.test(t)).toBe(true);
    for (const t of ["아이디", "비밀번호", "로그인", "가맹점 매출 조회"]) expect(NIBS_DOWN.test(t)).toBe(false);
  });
});

/* 가짜 로그인 화면 — 늦게 그려짐 (나이스 화면 파일이 느린 밤) · 점검 안내 */
const LATE_LOGIN = (ms: number) => `<!doctype html><meta charset="utf-8"><title>NIBS</title><body><script>
  setTimeout(() => { document.body.innerHTML = '<input type="password" id="pw">'; }, ${ms});
</script></body>`;
const DOWN_LOGIN = `<!doctype html><meta charset="utf-8"><title>NIBS</title><body><div>시스템 점검 중입니다. 22:00 ~ 23:00 (가맹점 1234567)</div></body>`;
/* 빈 로그인 화면 — 화면 파일은 다 왔는데 엔진 스크립트가 오류로 멈춤 (2026-12-15 ~ 17 '빈 화면 (요소 0개)') */
const BLANK_LOGIN = `<!doctype html><meta charset="utf-8"><title></title><script src="/websquare/javascript.wq?q=/bootloader"></script><body><script>throw new Error("WebSquare engine 20261215 not ready")</script></body>`;
const FORM_LOGIN = `<!doctype html><meta charset="utf-8"><title>NIBS</title><body><input type="password" id="pw"></body>`;

/* 가짜 통합거래조회 — 아이디 끝은 진짜 나이스와 같게(_body_sbx_CatIdS · _body_wfm_day_ibx_frDay · _body_btn_Search) */
const P = "mf_tac_layout_contents_body_";
const SEARCH_HTML = `<!doctype html><meta charset="utf-8"><body style="margin:0;font:14px sans-serif">
<div id="${P}sbx_CatIdS" style="position:absolute;top:40px;left:40px;width:200px;height:24px;border:1px solid #999"><span id="${P}sbx_CatIdS_label">선택</span></div>
<input id="${P}sbx_CatIdS_input" style="display:none;position:absolute;top:40px;left:40px;width:200px;height:24px">
<ul id="list" class="w2selectbox_layer" style="display:none;position:absolute;top:68px;left:40px;width:260px;background:#fff;margin:0;padding:0;list-style:none;z-index:5"></ul>
<input id="${P}wfm_day_ibx_frDay" style="position:absolute;top:40px;left:320px;width:100px">
<input id="${P}wfm_day_ibx_toDay" style="position:absolute;top:40px;left:440px;width:100px">
<button id="${P}btn_Search" style="position:absolute;top:40px;left:560px">조회</button>
<table id="sum" style="position:absolute;top:120px;left:40px"></table>
<script>
  const $ = (id) => document.getElementById(id);
  const P = "${P}";
  $(P + "sbx_CatIdS").onclick = () => { $(P + "sbx_CatIdS_input").style.display = "block"; };
  $(P + "sbx_CatIdS_input").oninput = (e) => {
    const v = e.target.value;
    $("list").innerHTML = v ? '<li id="it">[ ' + v + ' ] 가맹점</li>' : "";
    $("list").style.display = v ? "block" : "none";
    const it = $("it");
    if (it) it.onclick = () => { $(P + "sbx_CatIdS_label").textContent = "[" + v + "] 가맹점"; $("list").style.display = "none"; };
  };
  function busy(ms, done) {
    const d = document.createElement("div"); d.id = "___processbar2"; d.className = "w2processbar";
    d.style.cssText = "position:fixed;inset:0;z-index:9000;background:rgba(0,0,0,.1)";
    document.body.appendChild(d);
    setTimeout(() => { d.remove(); if (done) done(); }, ms);
  }
  $(P + "btn_Search").onclick = () => busy(1200, () => { $("sum").innerHTML = "<tr><td>합계</td><td>3</td><td>3</td><td>12,000</td></tr>"; });
  const q = location.search;
  // 공지 창 — 화면 전체 바탕 덮개(w2modal) + 가운데 창(w2window) · 닫기 X
  if (q.includes("notice")) setTimeout(() => {
    const m = document.createElement("div"); m.className = "w2modal"; m.style.cssText = "position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.3)";
    const w = document.createElement("div"); w.className = "w2window"; w.id = "mf_notice";
    w.style.cssText = "position:fixed;top:200px;left:300px;width:400px;height:160px;z-index:1001;background:#fff";
    w.innerHTML = '<div class="w2window_header">공지사항 <a class="w2window_close" href="javascript:void(0)">X</a></div><div>시스템 점검 안내 12월 12일 22:00 ~ 24:00</div>';
    document.body.append(m, w);
    w.querySelector(".w2window_close").onclick = () => { w.remove(); m.remove(); window.closedNotice = (window.closedNotice || 0) + 1; };
  }, 200);
  // 처리 중 표시가 9초 (예전엔 5초 안에 못 눌러 실패)
  if (q.includes("busy")) busy(9000);
  // 닫을 수 없는 창 — 칸이 든 창(비밀번호 변경 같은)이 계속 덮음
  if (q.includes("stuck")) setTimeout(() => {
    const w = document.createElement("div"); w.className = "w2window"; w.id = "mf_pwchange";
    w.style.cssText = "position:fixed;inset:0;z-index:1001;background:#fff";
    w.innerHTML = '<div>비밀번호 변경 안내</div><input type="text" id="newpw">';
    document.body.append(w);
  }, 200);
</script></body>`;

const CHROME = ["/opt/pw-browsers/chromium-1243/chrome-linux64/chrome", chromium.executablePath()].find((p) => p && existsSync(p));
describe.skipIf(!CHROME)("가짜 나이스 — 덮개 걷기 (진짜 크롬)", () => {
  /** 가짜 나이스 — loginByWay: 받는 방식(서버가 대신 · 크롬이 직접)마다 다른 로그인 화면, rootHtml: 나이스 첫 화면 */
  async function withNibs<T>(
    go: (nb: Nibs, log: string[]) => Promise<T>,
    opts: { loginDown?: boolean; loginHtml?: string; loginByWay?: { relay: string; direct: string }; rootHtml?: string } = {},
  ) {
    const orig = chromium.launch.bind(chromium);
    (chromium as any).launch = (o: any = {}) => orig({ ...o, executablePath: CHROME });
    const nb = await Nibs.open();
    (chromium as any).launch = orig;
    const ctx = (nb as any).ctx;
    await ctx.route(/nibs\.nicevan\.co\.kr/, async (route: any) => {
      const u = new URL(route.request().url());
      const login = u.pathname === new URL(NIBS_LOGIN).pathname;
      if ((login || u.pathname === "/") && opts.loginDown) return route.abort("connectionrefused");
      if (login && opts.loginByWay) return route.fulfill({ contentType: "text/html", body: nb.direct ? opts.loginByWay.direct : opts.loginByWay.relay });
      if (login && opts.loginHtml) return route.fulfill({ contentType: "text/html", body: opts.loginHtml });
      if (u.pathname === "/" && opts.rootHtml) return route.fulfill({ contentType: "text/html", body: opts.rootHtml });
      if (u.pathname === new URL(NIBS_MAIN).pathname) return route.fulfill({ contentType: "text/html", body: SEARCH_HTML });
      return route.fulfill({ body: "" });
    });
    const log: string[] = [];
    const say0 = console.log;
    console.log = (...xs: unknown[]) => void log.push(xs.join(" "));
    try {
      return await go(nb, log);
    } finally {
      console.log = say0;
      await nb.close();
      Nibs.preferDirect = false;
    }
  }
  const open = async (nb: Nibs, q: string) => {
    await (nb as any).page.goto(NIBS_MAIN + q, { waitUntil: "domcontentloaded" });
    await (nb as any).page.waitForTimeout(500);
  };

  it("공지 창(바탕 덮개 + 창)이 덮으면 X 로 닫고 단말기 · 기간 · 조회까지", async () => {
    await withNibs(async (nb, log) => {
      await open(nb, "?notice=1");
      await nb.pickTerminal("99990001");
      expect(log.some((l) => /\[덮개 닫음\] 가맹점 칸 — 창 div#mf_notice/.test(l))).toBe(true);
      expect(await (nb as any).page.evaluate("window.closedNotice")).toBe(1);
      await nb.setDates("2026-12-06", "2026-12-12");
      const sum = await nb.search();
      expect(sum).toMatchObject({ count: 3, sales: 12000 });
    });
  }, 120_000);

  it("처리 중 표시가 9초 덮으면 사라질 때까지 기다렸다 누름", async () => {
    await withNibs(async (nb, log) => {
      await open(nb, "?busy=1");
      await nb.pickTerminal("99990001");
      expect(log.some((l) => /\[덮개 기다림\] 가맹점 칸 — 처리 중 표시/.test(l))).toBe(true);
      expect(log.some((l) => /\[덮개 사라짐\] 가맹점 칸/.test(l))).toBe(true);
    });
  }, 120_000);

  it("닫을 수 없는 창(칸이 든 창)은 닫지 않고 — 무엇이 막았는지 한 줄로 오류", async () => {
    await withNibs(async (nb) => {
      await open(nb, "?stuck=1");
      const e = await nb.pickTerminal("99990001").catch((x) => x as Error);
      expect(e).toBeInstanceOf(Error);
      expect(e!.message).toMatch(/^'?가맹점 칸'? 누르기가 막힘 — 창 div#mf_pwchange/);
      expect(e!.message).not.toMatch(/\n/);
      expect(await (nb as any).page.locator("#mf_pwchange").count()).toBe(1);
    });
  }, 120_000);

  it("로그인 화면이 안 열리면 까닭을 남김 ('undefined' 아님)", async () => {
    await withNibs(
      async (nb) => {
        const e = await nb.login("tester01", "x").catch((x) => x as Error);
        expect(e!.message).toMatch(/로그인 화면을 못 엶 — 3번 다 \(net::ERR_CONNECTION_REFUSED\)/);
        expect(e!.message).not.toMatch(/undefined/);
      },
      { loginDown: true },
    );
  }, 120_000);

  it("로그인 칸이 늦게 나와도 화면 파일이 아직 오는 중이면 새로고침하지 않고 기다림 (2026-12-16 느린 밤)", async () => {
    await withNibs(
      async (nb, log) => {
        nb.loginWait = { first: 1000, again: 1000, most: 15000 };
        nb.inflight = 1; // 나이스 화면 파일 하나가 아직 오는 중
        const e = await nb.login("tester01", "x").catch((x) => x as Error);
        // 비밀번호 칸은 찾았고(4초 뒤) 그다음 아이디 칸이 없어 멈춤 — 새로고침은 안 함
        expect(e!.message).toBe("로그인 칸(아이디)을 못 찾음");
        expect(log.some((l) => /새로고침하지 않고 더 기다림/.test(l))).toBe(true);
        expect(log.some((l) => /로그인 칸 나옴 \(\d+초\)/.test(l))).toBe(true);
        expect(log.some((l) => /로그인 칸이 없음 —/.test(l))).toBe(false);
      },
      { loginHtml: LATE_LOGIN(4000) },
    );
  }, 120_000);

  it("로그인 칸을 끝내 못 찾으면 나이스가 보여 준 화면을 까닭으로 — 빈 화면 · 점검 안내 (숫자 가림)", async () => {
    await withNibs(
      async (nb, log) => {
        nb.loginWait = { first: 800, again: 800, most: 5000 };
        const e = await nb.login("tester01", "x").catch((x) => x as Error);
        expect(e!.message).toMatch(
          /^로그인 칸\(비밀번호\)을 못 찾음 — 빈 화면 \(요소 \d+개\) · 나이스 화면이 덜 열림 · 서버가 대신 받은 로그인 화면 · 크롬이 직접 받은 로그인 화면 · 크롬이 직접 받은 나이스 첫 화면 모두$/,
        );
        expect(log.some((l) => /로그인 칸이 없음 — 서버가 대신 받음 · 요소 \d+개 .* → 크롬이 직접 받아 로그인 화면 다시 엶/.test(l))).toBe(true);
        expect(log.some((l) => /→ 크롬이 직접 받아 나이스 첫 화면 다시 엶/.test(l))).toBe(true);
        expect(Nibs.preferDirect).toBe(false);
      },
      { loginHtml: LATE_LOGIN(60000) },
    );
    await withNibs(
      async (nb, log) => {
        nb.loginWait = { first: 800, again: 800, most: 5000 };
        const e = await nb.login("tester01", "x").catch((x) => x as Error);
        expect(e!.message).toMatch(/^로그인 칸\(비밀번호\)을 못 찾음 — 나이스 점검 안내 화면 'NIBS 시스템 점검 중입니다/);
        expect(e!.message).not.toMatch(/1234567/);
        expect(log.some((l) => /\[로그인 칸 없음\] 주소 .* 요소 \d+개/.test(l))).toBe(true);
        // 점검 안내면 다른 받는 방식 · 첫 화면으로 다시 열지 않음
        expect(log.some((l) => /로그인 칸이 없음 —/.test(l))).toBe(false);
      },
      { loginHtml: DOWN_LOGIN },
    );
  }, 120_000);

  it("서버가 대신 받은 로그인 화면이 빈 채로 멈추면 크롬이 직접 받아 다시 엶 · 다음 수집은 그 방식부터 (2026-12-17)", async () => {
    await withNibs(
      async (nb, log) => {
        nb.loginWait = { first: 1500, again: 3000, most: 8000 };
        expect(nb.direct).toBe(false);
        const e = await nb.login("tester01", "x").catch((x) => x as Error);
        // 비밀번호 칸은 찾았고(크롬이 직접 받은 화면) 그다음 아이디 칸이 없어 멈춤
        expect(e!.message).toBe("로그인 칸(아이디)을 못 찾음");
        expect(nb.direct).toBe(true);
        // 빈 화면의 모양 · 화면 오류를 남김 (숫자 가림)
        expect(log.some((l) => /\[화면 오류\] WebSquare engine # not ready/.test(l))).toBe(true);
        expect(log.some((l) => /로그인 칸이 없음 — 서버가 대신 받음 · 요소 \d+개 · 전체 \d+개 · 글자 \d+ · 스크립트 2개 \(\/websquare\/javascript\.wq, \(글\)\) · 파일 받음 \d+ · 못 받음 \d+ · 오는 중 0 · 화면 오류 1개 → 크롬이 직접 받아 로그인 화면 다시 엶/.test(l))).toBe(true);
        expect(log.some((l) => /로그인 칸 나옴 — 크롬이 직접 받은 로그인 화면/.test(l))).toBe(true);
        expect(log.every((l) => !/20261215/.test(l))).toBe(true);
      },
      { loginByWay: { relay: BLANK_LOGIN, direct: FORM_LOGIN } },
    );
    // 같은 서버의 다음 수집 — 크롬이 직접 받는 방식부터 (빈 화면을 20초 헛기다리지 않음)
    Nibs.preferDirect = true;
    await withNibs(
      async (nb, log) => {
        nb.loginWait = { first: 1500, again: 3000, most: 8000 };
        expect(nb.direct).toBe(true);
        const e = await nb.login("tester01", "x").catch((x) => x as Error);
        expect(e!.message).toBe("로그인 칸(아이디)을 못 찾음");
        expect(log.some((l) => /로그인 칸이 없음 —/.test(l))).toBe(false);
        expect(log.some((l) => /로그인 화면 열림 \(크롬이 직접 받음 · 응답 200 · text\/html/.test(l))).toBe(true);
      },
      { loginByWay: { relay: BLANK_LOGIN, direct: FORM_LOGIN } },
    );
  }, 120_000);

  it("두 받는 방식 모두 빈 로그인 화면이면 나이스 첫 화면으로 · 끝내 없으면 화면 오류까지 까닭으로", async () => {
    await withNibs(
      async (nb, log) => {
        nb.loginWait = { first: 800, again: 800, most: 5000 };
        const e = await nb.login("tester01", "x").catch((x) => x as Error);
        expect(e!.message).toBe("로그인 칸(아이디)을 못 찾음");
        expect(log.some((l) => /로그인 칸 나옴 — 크롬이 직접 받은 나이스 첫 화면/.test(l))).toBe(true);
        expect(Nibs.preferDirect).toBe(true);
      },
      { loginByWay: { relay: BLANK_LOGIN, direct: BLANK_LOGIN }, rootHtml: FORM_LOGIN },
    );
    await withNibs(
      async (nb) => {
        nb.loginWait = { first: 800, again: 800, most: 5000 };
        const e = await nb.login("tester01", "x").catch((x) => x as Error);
        expect(e!.message).toMatch(/^로그인 칸\(비밀번호\)을 못 찾음 — 빈 화면 \(요소 \d+개\) · 나이스 화면이 덜 열림 · .* 모두 · 화면 오류 'WebSquare engine # not ready'$/);
      },
      { loginByWay: { relay: BLANK_LOGIN, direct: BLANK_LOGIN }, rootHtml: BLANK_LOGIN },
    );
  }, 120_000);
});

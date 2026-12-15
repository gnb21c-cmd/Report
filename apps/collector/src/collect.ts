/* ============================================================
   POS 자동 수집 — 매일 밤 GitHub 가 OKPOS 점주 웹에서 카페 · 키즈 '영수증별 매출 상세현황' 엑셀을 받아
   입력 화면과 똑같이 계산해 클라우드(cafe · kids 칸)에 올림. 직원 PC 가 켜져 있을 필요 없음
   - 날짜: COLLECT_DATE (없으면 오늘, 한국 시간) · 지난 자료 채우기는 COLLECT_FROM ~ COLLECT_TO
   - COLLECT_DRY=1 이면 올리지 않고 확인만
   - 사람이 영수증별 엑셀로 이미 올린 칸은 덮지 않음 (사람이 나중에 올리면 사람 것이 이김). 상품별 정리표로 넣은 지난 자료는 영수증별로 바꿈
   - 엑셀 합계 줄과 계산이 다르면 올리지 않고 실패로 끝냄 (GitHub 가 알림 메일을 보냄)
   - 키즈 포스 판매가 없던 날 (2026-11-13 사장님 — 11-11): 오케이포스가 조회를 끝내고 영수증 0건('엑셀 출력할 자료가 없습니다')이면
     '판매 없음' 칸(none)을 올림 → 보고 앱 경고 대신 '키즈 포스 판매 없음'. 키즈 포스가 매출을 늦게 보낼 수 있어
     하루 수집 때 이틀 전 · 사흘 전의 '판매 없음' 키즈 칸을 다시 받아 영수증이 생겼으면 그 숫자로 바꿈 (카페는 0건이면 그대로 실패)
   공개 저장소라 기록(로그)에는 줄 수 · 일치 여부만 남김 (매출 숫자 · 매장 이름 없음)
   ============================================================ */
import { addDays, buildStorePart, dayRange, emptySalesPart, parseReceiptSheet, partCheck, sectorLookup } from "@report/core";
import { fbLogin, readCafePiece, readProducts, readStores, writeCafePiece, writeLines, writeStores } from "./firebase";
import type { Frame } from "playwright";
import { isExcelBlocked, mask, Okpos, OkposExcelBlocked, readRows, say, type Store } from "./okpos";

/** 정한 시간 안에 안 끝나면 실패 */
const timeout = <T>(p: Promise<T>, ms: number) => {
  p.catch(() => {}); // 늦게 실패해도 프로그램이 죽지 않게 (브라우저를 닫으면 남은 일이 실패함)
  let t: NodeJS.Timeout | undefined;
  return Promise.race([p, new Promise<never>((_, no) => (t = setTimeout(() => no(new Error(`${ms / 1000}초 안에 안 끝남`)), ms)))]).finally(() => clearTimeout(t));
};

export const AUTO_BY = "자동 수집 (OKPOS)";
const STORES: Store[] = ["cafe", "kids"];
const LABEL: Record<Store, string> = { cafe: "카페", kids: "키즈" };

const env = (k: string) => process.env[k] || "";
const todayKst = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

async function main() {
  // 하루: COLLECT_DATE (없으면 오늘) · 여러 날: COLLECT_FROM ~ COLLECT_TO (지난 자료 채우기)
  const from = env("COLLECT_FROM") || env("COLLECT_DATE") || todayKst();
  const to = env("COLLECT_TO") || from;
  const dry = env("COLLECT_DRY") === "1";
  const halfOnly = env("COLLECT_HALF_ONLY") === "1";
  if (![from, to].every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)) || from > to) throw new Error(`날짜 모양이 이상함: ${from} ~ ${to}`);
  if (!env("OKPOS_ID") || !env("OKPOS_PW")) throw new Error("OKPOS_ID · OKPOS_PW 가 없습니다 (GitHub Secrets)");
  const dates = dayRange(from, to);
  say(`날짜 ${from}${to !== from ? ` ~ ${to} (${dates.length}일)` : ""}${dry ? " · 확인만 (올리지 않음)" : ""}`);

  // 확인만 할 때도 클라우드는 읽음 (분류표 · 이미 올린 값과 견주기)
  const fb = env("WEATHER_EMAIL")
    ? await fbLogin({ apiKey: env("FIREBASE_API_KEY"), projectId: env("FIREBASE_PROJECT_ID"), board: env("REPORT_BOARD_KEY"), email: env("WEATHER_EMAIL"), password: env("WEATHER_PASSWORD") })
    : null;
  const table = fb ? await readProducts(fb) : {};

  const problems: string[] = [];
  // OKPOS 화면이 가끔 응답 없이 멈춤 → 한 칸에 2분이 넘으면 끊고 다시 로그인해서 한 번 더
  let ok = await Okpos.open();
  let mf: Frame;
  const start = async () => {
    await ok.login(env("OKPOS_ID"), env("OKPOS_PW"));
    mf = await ok.openReceipts();
  };
  const restart = async () => {
    await ok.close().catch(() => {});
    ok = await Okpos.open();
    await start();
  };
  // OK포스가 엑셀 받기를 막아 두면(서버 작업 안내 창 — 2026-12-15) 남은 칸도 같으니 다시 로그인하지 않고 바로 실패
  let blocked = false;
  const fetchDay = async (store: Store, date: string) => {
    if (blocked) throw new OkposExcelBlocked();
    try {
      return await timeout(
        (async () => {
          await ok.pickShop(mf, store);
          // 키즈는 판매 없는 날이 있음 — 조회가 끝나고 0건이면 파일 없이 rows 0
          return ok.download(mf, date, { allowEmpty: store === "kids" });
        })(),
        120_000,
      );
    } catch (e) {
      if (isExcelBlocked(e)) blocked = true;
      throw e;
    }
  };
  /** 한 번 더 — 막힘이면 다시 로그인하지 않음 */
  const retry = async (e: unknown, why: string) => {
    if (isExcelBlocked(e)) throw e;
    say(`${why}: ${mask((e as Error).message)} → 다시 로그인해서 한 번 더`);
    await restart();
  };
  const blockedOnce = (label: string, e: unknown) => {
    if (!isExcelBlocked(e)) return false;
    if (!problems.some((p) => p.startsWith("OKPOS: "))) problems.push(`OKPOS: ${mask((e as Error).message)} (${label}부터)`);
    return true;
  };
  const range = dates.length > 1;
  let sent = 0;
  try {
    // 로그인 · 영수증 화면이 안 되면 새 브라우저로 한 번 더 (오케이포스가 느릴 때 — 2026-11-13)
    await start().catch(async (e) => {
      say(`${mask((e as Error).message)} → 다시 로그인해서 한 번 더`);
      await restart();
    });
    for (const date of dates) {
      // 50% 할인 개수만 채우기 — 카페 엑셀을 다시 받아 이미 올린 칸에 bakeryHalf · bakeryHalfBy 만 더함 (매출 값은 그대로)
      if (halfOnly && fb) {
        try {
          const piece = await readCafePiece(fb, date);
          if (!piece?.p) {
            say(`${date}: 카페 칸이 없어 건너뜀`);
            continue;
          }
          const d = await fetchDay("cafe", date).catch(async (e) => {
            await retry(e, `${date} 카페`);
            return fetchDay("cafe", date);
          });
          const sheet = parseReceiptSheet(readRows(d.buf));
          if (sheet.from && sheet.from !== date) throw new Error(`엑셀 조회일자가 ${sheet.from}`);
          const r = buildStorePart({ store: "cafe", date, file: "half.xls", sheet, sectorOf: sectorLookup(table) });
          // 같은 엑셀인지 — 사람이 올린 값과 POS 합계가 같을 때만
          if (Math.round(r.part.posNet) !== Math.round(piece.p.posNet)) throw new Error("올린 값과 POS 합계가 달라 건너뜀");
          await writeCafePiece(fb, date, { ...piece, p: { ...piece.p, bakeryHalf: r.part.bakeryHalf, bakeryHalfBy: r.part.bakeryHalfBy } });
          await writeLines(fb, date, "cafe", r.lines);
          sent++;
          say(`${date}: 50% 할인 채움`);
        } catch (e) {
          if (!blockedOnce(date, e)) problems.push(`${date}: ${mask((e as Error).message)}`);
        }
        continue;
      }
      const have = fb ? await readStores(fb, date) : {};
      const out: Parameters<typeof writeStores>[3] = [];
      for (const store of STORES) {
        const old = have[store];
        // 사람이 영수증별 엑셀로 올린 칸은 그대로 (상품별 정리표로 넣은 지난 자료는 영수증별로 바꿈 — 입력 화면과 같은 규칙)
        if (!dry && old && old.by !== AUTO_BY && old.p?.basis === "receipt") {
          say(`${date} ${LABEL[store]}: 사람이 영수증별로 올린 칸이라 건너뜀`);
          continue;
        }
        // 여러 날 채우기는 이미 자동으로 올린 날을 건너뜀 (멈춘 데서 이어 하기)
        if (!dry && range && old?.by === AUTO_BY) continue;
        try {
          let d: Awaited<ReturnType<typeof fetchDay>>;
          try {
            d = await fetchDay(store, date);
          } catch (e) {
            await retry(e, `${date} ${LABEL[store]}`);
            d = await fetchDay(store, date);
          }
          const file = `OKPOS 자동 ${date} ${LABEL[store]}.xls`;
          if (d.rows === 0) {
            // 키즈 포스 판매 없음 — 오케이포스 영수증 0건
            const r = emptySalesPart(store, date, file, sectorLookup(table));
            say(`${date} ${LABEL[store]}: 판매 없음 (오케이포스 영수증 0건)`);
            out.push({ kind: store, part: r.part, file, lines: r.lines });
            continue;
          }
          const sheet = parseReceiptSheet(readRows(d.buf));
          if (sheet.from && (sheet.from !== date || sheet.to !== date)) throw new Error(`엑셀 조회일자가 ${sheet.from} ~ ${sheet.to} (요청 ${date})`);
          const r = buildStorePart({ store, date, file, sheet, sectorOf: sectorLookup(table) });
          const check = partCheck(r.part);
          say(`${date} ${LABEL[store]}: 판매 줄 ${sheet.lines.length}개 · 반품 짝 ${r.matches.length}건 · 짝 없는 반품 ${r.unmatched.length}건 · ${check.ok ? "엑셀 합계와 일치" : "엑셀 합계와 다름"}`);
          if (!check.ok) throw new Error("엑셀 합계와 계산이 다름 — 입력 화면에서 직접 확인해 주세요");
          if (old?.p) {
            // 이미 있던 값과 견줌 (숫자는 기록에 남기지 않고 같다 · 다르다만)
            const same = (k: string) => Math.round(Number(old.p[k]) || 0) === Math.round(Number((r.part as any)[k]) || 0);
            const keys = ["posNet", "voucher", "cups", "teams"].filter((k) => k in old.p);
            const diff = keys.filter((k) => !same(k));
            const sec = Object.keys(old.p.sectors || {}).filter((k) => Math.round(old.p.sectors[k]) !== Math.round((r.part.sectors as any)[k] || 0));
            const who = old.by === AUTO_BY ? "자동" : old.p.basis === "receipt" ? "사람 · 영수증별" : "사람 · 상품별";
            say(`  있던 값(${who})과 견줌: ${diff.length || sec.length ? `다름 — ${[...diff, ...sec.map((k) => `분류 ${k}`)].join(", ")}` : "같음"}`);
          }
          out.push({ kind: store, part: r.part, file, lines: r.lines });
        } catch (e) {
          if (!blockedOnce(`${date} ${LABEL[store]}`, e)) problems.push(`${date} ${LABEL[store]}: ${mask((e as Error).message)}`);
        }
      }
      if (fb && !dry && out.length) {
        await writeStores(fb, AUTO_BY, date, out);
        sent += out.length;
      }
    }
    // 판매 없음으로 올린 키즈 칸 다시 확인 (하루 수집 때만 — 키즈 포스가 매출을 늦게 보냈을 수 있음)
    if (fb && !range && !halfOnly) {
      for (const back of [1, 2]) {
        const date = addDays(from, -back);
        const old = (await readStores(fb, date)).kids;
        if (!old || old.by !== AUTO_BY || !old.p?.none) continue;
        try {
          const d = await fetchDay("kids", date).catch(async (e) => {
            await retry(e, `${date} 키즈 다시 확인`);
            return fetchDay("kids", date);
          });
          if (d.rows === 0) {
            say(`${date} 키즈: 다시 봐도 판매 없음`);
            continue;
          }
          const sheet = parseReceiptSheet(readRows(d.buf));
          if (sheet.from && (sheet.from !== date || sheet.to !== date)) throw new Error(`엑셀 조회일자가 ${sheet.from} ~ ${sheet.to} (요청 ${date})`);
          const file = `OKPOS 자동 ${date} 키즈.xls`;
          const r = buildStorePart({ store: "kids", date, file, sheet, sectorOf: sectorLookup(table) });
          const check = partCheck(r.part);
          say(`${date} 키즈: 다시 보니 판매 줄 ${sheet.lines.length}개 · ${check.ok ? "엑셀 합계와 일치" : "엑셀 합계와 다름"}`);
          if (!check.ok) throw new Error("엑셀 합계와 계산이 다름 — 입력 화면에서 직접 확인해 주세요");
          if (!dry) {
            await writeStores(fb, AUTO_BY, date, [{ kind: "kids", part: r.part, file, lines: r.lines }]);
            sent++;
          }
        } catch (e) {
          if (!blockedOnce(`${date} 키즈 다시 확인`, e)) problems.push(`${date} 키즈 다시 확인: ${mask((e as Error).message)}`);
        }
      }
    }
  } finally {
    await ok.close();
  }
  if (!dry) say(`클라우드에 올림: ${sent}칸`);
  if (problems.length) {
    for (const p of problems) say(`문제 — ${p}`);
    process.exit(1);
  }
}

main().catch((e) => {
  say(`멈춤: ${mask((e as Error).message)}`);
  process.exit(1);
});

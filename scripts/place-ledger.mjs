#!/usr/bin/env node
// 멈춤(장소 정본 이관 6단계, 2026-12): 원장(place-ledger.json)은 yuramit-data 정본에서 scripts/pull-places.mjs로 받는다.
// 실행하면 안내만 내고 멈춘다. 내보낸 함수(retiredIds · appendActive · syncLedger)는 멈춘 추가 장소 스크립트와 테스트가 쓴다(11단계에서 지운다).
// 투어 플래너 장소 id 원장(src/features/planner/data/place-ledger.json)을 장소 데이터에 맞춘다.
// 원장은 develop · main에 한 번이라도 들어간 플래너 장소 id를 모두 적는다. 웹 전체 이력(2026-09-25 첫 커밋부터)으로 시작했다:
// 4,987개 = 지금 장소 4,855(active) + 같은 장소로 합친 90(merged) + 아주 뺀 42(removed: 맥도날드 9 · 충주 라이트월드 · 보물 사찰 27 · 식당 · 빵집 5)
//
// 행: { id, status, aliasOf, firstSeen, reason }
//   - status active: places.json · added-places.json에 있다
//   - status merged: place-aliases.json으로 aliasOf(남긴 장소, active)에 이어진다. reason은 scripts/data/same-places.csv의 까닭
//   - status removed: place-tombstones.json에 묘비(이름 · 까닭 · 뺀 날 · 커밋)가 있다. reason은 묘비의 까닭
//   - firstSeen: 처음 들어간 날(YYYY-MM-DD, 한국 시각)
//
// 규칙(src/features/planner/data.test.ts가 검사한다):
//   - id는 저장된 값이다. 이름 · 도시로 다시 계산하지 않고, 이미 있는 id 문자열을 바꾸지 않는다
//   - 원장은 줄지 않는다. 행을 지우지 않고, 새 id는 끝에 붙인다(앞 4,987행은 시작 원장 그대로)
//   - 장소를 뺄 때는 같은 곳에 합치거나(merge-same-places.mjs → merged) 묘비를 적는다(place-tombstones.json → removed). 아무 기록 없이 빠지면 멈춘다
//   - 합친 id · 뺀 id는 새 장소로 다시 넣지 않는다(add-*-places.mjs mergeAdded가 건너뛴다).
//     뺀 장소를 되살리려면 사람이 판단해 묘비를 지우고 원장 행의 status를 active로 바꾼 뒤 장소를 다시 넣는다(id는 그대로)
//
// 사용법(장소를 더하거나 합치거나 뺀 뒤):
//   node scripts/place-ledger.mjs [--dry]
//   npm run format
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { movedToYuramitData } from "./lib/moved.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = resolve(ROOT, "src/features/planner/data");
export const LEDGER_FILE = "place-ledger.json";

/** @typedef {{ id: string, status: string, aliasOf: string, firstSeen: string, reason: string }} LedgerRow */

/** 오늘(한국 시각, YYYY-MM-DD) */
export function today(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(
    now,
  );
}

/**
 * 합치거나 뺀 id(원장 status가 active가 아닌 행). 새 장소로 다시 넣지 않는다
 * @param {LedgerRow[] | undefined} ledger
 * @returns {Map<string, LedgerRow>}
 */
export function retiredIds(ledger) {
  return new Map(
    (ledger ?? []).filter((r) => r.status !== "active").map((r) => [r.id, r]),
  );
}

/**
 * 새 장소 id를 원장 끝에 active로 붙인 새 원장. 이미 있는 id는 그대로 둔다
 * @param {LedgerRow[]} ledger
 * @param {readonly string[]} ids
 * @returns {LedgerRow[]}
 */
export function appendActive(ledger, ids, firstSeen = today()) {
  const known = new Set(ledger.map((r) => r.id));
  const out = [...ledger];
  for (const id of ids) {
    if (known.has(id)) continue;
    known.add(id);
    out.push({ id, status: "active", aliasOf: "", firstSeen, reason: "" });
  }
  return out;
}

/**
 * 원장을 장소 데이터에 맞춘다(순수 함수, 테스트용).
 * 새 장소 id는 끝에 붙이고, 원장 행의 status · aliasOf · reason을 장소 · 별명 · 묘비에 맞춘다. 행은 지우지 않는다.
 * @param {LedgerRow[]} ledger
 * @param {{ activeIds: string[], aliases: Record<string,string>, tombstones: Record<string,{reason:string}>, mergeReasons?: Record<string,string>, firstSeen?: string }} data
 * @returns {{ ledger: LedgerRow[], added: string[], changed: string[], problems: string[] }}
 */
export function syncLedger(
  ledger,
  { activeIds, aliases, tombstones, mergeReasons = {}, firstSeen = today() },
) {
  const active = new Set(activeIds);
  const problems = [];
  const changed = [];
  for (const id of Object.keys(tombstones))
    if (active.has(id) || Object.hasOwn(aliases, id))
      problems.push(`${id}: 묘비가 있는데 장소 · 별명에도 있다`);
  for (const [drop, keep] of Object.entries(aliases)) {
    if (active.has(drop))
      problems.push(`${drop}: 별명(→ ${keep})이 있는데 장소에도 있다`);
    if (!active.has(keep))
      problems.push(`${drop}: 별명이 가리키는 ${keep}이 장소에 없다`);
  }
  const out = ledger.map((row) => {
    const { id } = row;
    let next;
    if (active.has(id))
      next = {
        ...row,
        status: "active",
        aliasOf: "",
        reason: row.status === "active" ? row.reason : "",
      };
    else if (Object.hasOwn(aliases, id))
      next = {
        ...row,
        status: "merged",
        aliasOf: aliases[id],
        reason: mergeReasons[id] || row.reason,
      };
    else if (Object.hasOwn(tombstones, id))
      next = {
        ...row,
        status: "removed",
        aliasOf: "",
        reason: tombstones[id].reason,
      };
    else {
      problems.push(
        `${id}: 장소에서 빠졌는데 별명(place-aliases.json) · 묘비(place-tombstones.json)가 없다`,
      );
      return row;
    }
    if (
      next.status !== row.status ||
      next.aliasOf !== row.aliasOf ||
      next.reason !== row.reason
    )
      changed.push(id);
    return next;
  });
  const known = new Set(ledger.map((r) => r.id));
  for (const id of [...Object.keys(aliases), ...Object.keys(tombstones)])
    if (!known.has(id))
      problems.push(`${id}: 원장에 없는 id가 별명 · 묘비에 있다`);
  const added = activeIds.filter((id) => !known.has(id));
  return {
    ledger: appendActive(out, added, firstSeen),
    added,
    changed,
    problems,
  };
}

async function main() {
  movedToYuramitData(
    "scripts/place-ledger.mjs",
    "원장은 places/master.csv(id · status)와 aliases.csv다. 합치기는 make place-merge, 빼기는 묘비 행, 그 뒤 make places → web/planner/place-ledger.json으로 받는다",
  );
  // add-*-places.mjs가 이 파일을 import하므로 CSV 파서는 실행할 때만 불러 순환 import를 피한다
  const { parseCsv } = await import("./lib/csv.mjs");
  const dry = process.argv.includes("--dry");
  const read = (f) => JSON.parse(readFileSync(resolve(DATA, f), "utf8"));
  const ledger = read(LEDGER_FILE);
  const activeIds = [...read("places.json"), ...read("added-places.json")].map(
    (p) => p.id,
  );
  const mergeReasons = Object.fromEntries(
    parseCsv(
      readFileSync(resolve(ROOT, "scripts/data/same-places.csv"), "utf8"),
    ).map((r) => [r.drop, r.reason]),
  );
  const res = syncLedger(ledger, {
    activeIds,
    aliases: read("place-aliases.json"),
    tombstones: read("place-tombstones.json"),
    mergeReasons,
  });
  for (const id of res.added) console.log(`  + ${id}`);
  for (const id of res.changed) {
    const r = res.ledger.find((x) => x.id === id);
    console.log(`  ~ ${id} → ${r.status}${r.aliasOf ? ` (${r.aliasOf})` : ""}`);
  }
  for (const p of res.problems) console.error(`  ! ${p}`);
  console.log(
    `원장 ${ledger.length} → ${res.ledger.length}행 (새 id ${res.added.length} · 상태 바뀜 ${res.changed.length} · 문제 ${res.problems.length})`,
  );
  if (res.problems.length > 0) {
    console.error("문제가 있어 원장을 쓰지 않았다");
    process.exitCode = 1;
    return;
  }
  if (dry || (res.added.length === 0 && res.changed.length === 0)) {
    console.log(dry ? "--dry: 파일은 그대로" : "바뀐 것이 없어 파일은 그대로");
    return;
  }
  writeFileSync(
    resolve(DATA, LEDGER_FILE),
    JSON.stringify(res.ledger, null, 2) + "\n",
  );
  console.log("썼다. npm run format 을 돌려 포맷을 맞추세요");
}

if (
  process.argv[1] &&
  import.meta.url === new URL(`file://${process.argv[1]}`).href
)
  main();

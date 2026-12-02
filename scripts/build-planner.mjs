#!/usr/bin/env node
// 투어 플래너 관문(hubs) · 출발지(origins)를 PoC에서 다시 맞춘다. src/features/planner/data/regions.json의 웹 몫이다.
//
// 장소 정본 이관(2026-12, 6단계) 뒤로 이 스크립트의 장소 부분은 멈췄다. 장소(places.json · place-details.json)와
// 권역 · 도시 · 도시별 장소 수(regions.json의 regions · cities · placeCounts)는 yuramit-data가 정본이라
// scripts/pull-places.mjs로 받는다(docs/structure.md 「장소 데이터는 yuramit-data에서 받는다」). 이 스크립트는 그 칸을 쓰지 않는다.
// 예전에 PoC 체류시간 CSV · DATA · 장소.csv를 합쳐 장소를 만들던 규칙은 yuramit-data place_tools/seed(시작값)와 git 이력에 있다.
//
// 사용법:
//   node scripts/build-planner.mjs <Tour Planner.dc.html> <파생 데이터 폴더>
//   npm run format   # JSON을 리포 포맷으로 맞춘다
//
// 원천 (Tour-Navigator-App main f44eb97 · 2026-09-27, 원천 파일은 이 리포에 넣지 않는다):
//   - Tour Planner.dc.html                 REGION_HUB · ORIGINS
//   - 파생 데이터/지역거점.csv (110)        관문 수단(수도권 전철 metro를 더한 화면 실행 값)
//   - 파생 데이터/출발지.csv (61)           출발지 수단(위와 같다)
//
// 규칙:
//   - 관문 · 출발지의 모양은 REGION_HUB · ORIGINS 그대로(항공 · 배 좌표, 울릉 항로 등). 지역거점.csv · 출발지.csv에
//     없는 필드가 있어서다. 수단(modes)만 CSV 값으로 바꾸고, 이름 · 좌표는 CSV와 대조해 출력한다
//   - 관문은 장소가 있는 도시(받은 places.json · added-places.json의 locKo)만 맞춘다
//   - 지금 regions.json에 있는 관문 · 출발지는 그 자리에서 바꾸고, 새 것은 뒤에 붙인다. PoC에 없는 것(장소를 더할 때
//     지오코딩으로 붙인 관문 등)은 그대로 둔다. 백령도 · 연평도와 인천항 연안여객터미널 백령 · 연평 항로는
//     scripts/data/manual-regions.json을 마지막에 덧붙인다(scripts/manual-regions.mjs)
//   - course/data/hubs.json의 origins는 테마 코스용이라 따로 둔다
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { parseCsv } from "./lib/csv.mjs";
import { applyManualRegions } from "./manual-regions.mjs";

const [plannerPath, derivedDir, ...rest] = process.argv.slice(2);
if (!plannerPath || !derivedDir || rest.length > 0) {
  console.error(
    "사용법: node scripts/build-planner.mjs <Tour Planner.dc.html> <파생 데이터 폴더>\n" +
      "(장소 · 권역 · 도시는 yuramit-data에서 받는다: node scripts/pull-places.mjs)",
  );
  process.exit(1);
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = resolve(ROOT, "src/features/planner/data");
const readJson = (f) => JSON.parse(readFileSync(resolve(OUT_DIR, f), "utf8"));
const readCsv = (f) => parseCsv(readFileSync(resolve(derivedDir, f), "utf8"));

// ── Tour Planner.dc.html 상수 ───────────────────────────────────────
const plannerLines = readFileSync(plannerPath, "utf8").split("\n");

/** 맨 앞 줄의 `const NAME={` … `};` 블록을 평가한다 */
function evalConst(name) {
  const start = plannerLines.findIndex((l) =>
    new RegExp(`^const ${name}\\s*=`).test(l),
  );
  if (start < 0) throw new Error(`Tour Planner.dc.html에 ${name}이 없습니다`);
  const end = plannerLines.findIndex((l, i) => i > start && /^};/.test(l));
  if (end < 0)
    throw new Error(`Tour Planner.dc.html의 ${name} 끝을 찾지 못했습니다`);
  return vm.runInNewContext(
    `${plannerLines.slice(start, end + 1).join("\n")}\n;${name}`,
  );
}

const REGION_HUB = evalConst("REGION_HUB");
const ORIGINS = evalConst("ORIGINS");
const hubRows = readCsv("지역거점.csv");
const originRows = readCsv("출발지.csv");
const regions = readJson("regions.json");
const usedCities = new Set(
  [...readJson("places.json"), ...readJson("added-places.json")].map(
    (p) => p.locKo,
  ),
);

// ── 관문 · 출발지 ───────────────────────────────────────────────────
const modesOf = (v) => (v ? v.split("|") : []);
const hubCheck = { csvOnly: 0, htmlOnly: 0, name: 0, latLng: 0, modes: 0 };
const hubCsv = new Map(hubRows.map((r) => [r["시군"], r]));
const hubs = { ...regions.hubs };
for (const [c, h] of Object.entries(REGION_HUB)) {
  const row = hubCsv.get(c);
  if (!row) {
    hubCheck.htmlOnly++;
    continue;
  }
  if (row["관문"] !== h.ko || row["관문(영문)"] !== h.en) hubCheck.name++;
  if (Number(row["위도"]) !== h.lat || Number(row["경도"]) !== h.lng)
    hubCheck.latLng++;
  const modes = modesOf(row["수단"]);
  if (modes.join("|") !== (h.modes ?? []).join("|")) hubCheck.modes++;
  // 여행 정보 탭 · 일정의 관문: 장소가 있는 도시만
  if (usedCities.has(c)) hubs[c] = { ...h, modes };
}
for (const c of hubCsv.keys()) if (!(c in REGION_HUB)) hubCheck.csvOnly++;

const originCheck = { csvOnly: 0, htmlOnly: 0, name: 0, latLng: 0, modes: 0 };
const originCsv = new Map(originRows.map((r) => [r["키"], r]));
const origins = { ...regions.origins };
for (const [k, o] of Object.entries(ORIGINS)) {
  const row = originCsv.get(k);
  if (!row) {
    originCheck.htmlOnly++;
    origins[k] = o;
    continue;
  }
  if (row["출발지"] !== o.ko || row["출발지(영문)"] !== o.en)
    originCheck.name++;
  if (Number(row["위도"]) !== o.lat || Number(row["경도"]) !== o.lng)
    originCheck.latLng++;
  const modes = modesOf(row["수단"]);
  if (modes.join("|") !== (o.modes ?? []).join("|")) originCheck.modes++;
  origins[k] = { ...o, modes };
}
for (const k of originCsv.keys()) if (!(k in ORIGINS)) originCheck.csvOnly++;

// ── 쓰기: regions.json의 hubs · origins만 바꾼다(키 순서 그대로) ─────
const out = { ...regions, hubs, origins };
applyManualRegions(out);
const file = resolve(OUT_DIR, "regions.json");
writeFileSync(file, JSON.stringify(out, null, 2) + "\n", "utf8");
console.log(
  "wrote",
  file,
  "(hubs · origins만. regions · cities · placeCounts는 받은 정본 그대로)",
);

// ── 대조 ────────────────────────────────────────────────────────────
console.log(
  "장소 도시 중 관문 없는 도시",
  [...usedCities].filter((c) => !hubs[c]),
);
console.log(
  "관문",
  Object.keys(hubs).length,
  "/ 지역거점.csv",
  hubRows.length,
  hubCheck,
);
console.log(
  "출발지",
  Object.keys(origins).length,
  "/ 출발지.csv",
  originRows.length,
  originCheck,
);

#!/usr/bin/env node
// PoC(Tour Planner.dc.html)에 없는 관문 · 출발지를 regions.json에 덧붙인다.
//   입력: scripts/data/manual-regions.json (사람이 적은 표, 출처는 docs/structure.md 「섬 여행」)
//     - hubs · origins: regions.json 같은 칸에 그대로 넣을 값(같은 key가 있으면 그 자리에서 바꾼다)
//     - regionCities · cities: 권역 도시 목록 · 도시(en · 중심 좌표). 장소 정본 이관(2026-12) 뒤로 이 두 칸은
//       yuramit-data data/mapping/cities.json(도시 등록부)이 정본이라 쓰지 않고, 받은 regions.json과 같은지 확인만 한다
//       (다르면 멈춘다. 고칠 곳은 yuramit-data다 → make places → node scripts/pull-places.mjs)
//   출력: src/features/planner/data/regions.json (hubs · origins만)
//
// 사용법:
//   node scripts/manual-regions.mjs   # 지금 regions.json에 덧붙인다(여러 번 돌려도 같다)
//   npm run format
// scripts/build-planner.mjs(관문 · 출발지)도 regions.json을 쓰기 전에 applyManualRegions를 불러, 다시 빌드해도 이 값이 남는다.
//
// 지금 든 것: 백령도 · 연평도(인천 옹진군, 수도권). 인천항 연안여객터미널에서만 여객선이 떠나는 항구 섬(features/planner/island.ts)

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MANUAL = resolve(ROOT, "scripts/data/manual-regions.json");
const TARGET = resolve(ROOT, "src/features/planner/data/regions.json");

/** regions.json 값의 hubs · origins에 수기 표를 덧붙인다. 넘긴 값을 고치고 돌려준다 */
export function applyManualRegions(data, manual = loadManualRegions()) {
  for (const field of ["hubs", "origins"])
    for (const [k, v] of Object.entries(manual[field] ?? {}))
      data[field][k] = v;
  return data;
}

/** 수기 표의 권역 도시 · 도시 값이 받은 regions.json(정본)과 다른 곳을 문장 목록으로 돌려준다 */
export function manualRegionProblems(data, manual = loadManualRegions()) {
  const out = [];
  for (const [key, list] of Object.entries(manual.regionCities ?? {})) {
    const region = data.regions.find((r) => r.key === key);
    if (!region) out.push(`권역 ${key}가 없다`);
    else
      for (const c of list)
        if (!region.cities.includes(c)) out.push(`권역 ${key}에 ${c}가 없다`);
  }
  for (const [k, v] of Object.entries(manual.cities ?? {}))
    if (JSON.stringify(data.cities[k]) !== JSON.stringify(v))
      out.push(
        `도시 ${k}: 받은 값 ${JSON.stringify(data.cities[k])} ≠ 수기 표 ${JSON.stringify(v)}`,
      );
  return out;
}

export function loadManualRegions() {
  return JSON.parse(readFileSync(MANUAL, "utf8"));
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const data = JSON.parse(readFileSync(TARGET, "utf8"));
  const problems = manualRegionProblems(data);
  if (problems.length) {
    console.error(
      [
        "수기 도시 표가 받은 regions.json(yuramit-data 도시 등록부)과 다르다:",
        ...problems.map((p) => `  ${p}`),
        "도시 · 권역은 yuramit-data data/mapping/cities.json에서 고치고 make places → node scripts/pull-places.mjs",
      ].join("\n"),
    );
    process.exit(1);
  }
  applyManualRegions(data);
  writeFileSync(TARGET, JSON.stringify(data, null, 2) + "\n", "utf8");
  console.log("wrote", TARGET, "(hubs · origins)");
}

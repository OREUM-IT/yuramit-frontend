#!/usr/bin/env node
// 다국어 지명 검토 시트: 도시 · 장소 이름(한국어 · 영어 · 중 · 일 · 스페인어)을 한 표로 내보내고, 고친 표를 다시 받는다(2026-10-05).
//
//   내보내기: node scripts/names-sheet.mjs export <out.csv>
//     열: kind(city · place) · id(도시는 한국어 이름) · city · cat · ko · en · zh · ja · es · zh_src · ja_src (공식 · 앱)
//     엑셀에서 바로 열리게 UTF-8 BOM을 붙인다. 장소의 중 · 일 「공식」은 원천 공식 명칭(names/data), 「앱」은 앱이 옮긴 이름이다
//
//   받기: node scripts/names-sheet.mjs import <edited.csv> [--dry]
//     지금 데이터와 다른 칸만 옮긴다. 장소 정본 이관(2026-12) 뒤로 받는 길을 둘로 나눴다
//       - 웹이 갖는 이름은 이 리포에 바로 쓴다
//         · 도시 중 · 일 · 스페인어: scripts/data/city-names.csv 의 그 칸 → node scripts/city-names.mjs
//         · 장소의 앱 번역 이름(공식 명칭이 없는 중 · 일, 스페인어): src/features/translations/data/place-names.<언어>.json
//       - 정본(yuramit-data) 이름은 이 리포에 쓰지 않고 yuramit-data에 낼 고침으로 내보낸다(<edited.csv>.yuramit-data.sh)
//         · 장소 한국어 · 영어 이름: pending 고침(place-fix --field name, 사람이 판정해 accepted로 바꾼다)
//         · 도시 영어 이름(도시 등록부 data/mapping/cities.json) · 장소 공식 중 · 일 이름: 고칠 곳만 알린다
//     그 뒤 npm run format · npm run check. yuramit-data 고침은 그쪽 PR → make places → node scripts/pull-places.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCsv, toCsv as csvText } from "./lib/csv.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => JSON.parse(readFileSync(resolve(ROOT, p), "utf8"));
const NAME_LANGS = ["ko", "en", "zh", "ja", "es"];
export const SHEET_COLUMNS = [
  "kind",
  "id",
  "city",
  "cat",
  ...NAME_LANGS,
  "zh_src",
  "ja_src",
];

export const toCsv = (rows, cols = SHEET_COLUMNS) => csvText(rows, cols);

/** 지금 앱 데이터의 이름 시트 행(도시 → 장소 순) */
export function currentSheet() {
  const regions = read("src/features/planner/data/regions.json");
  const cityRows = parseCsv(
    readFileSync(resolve(ROOT, "scripts/data/city-names.csv"), "utf8"),
  );
  const official = {};
  const app = {};
  for (const l of ["zh", "ja", "es"]) {
    official[l] = read(`src/features/names/data/${l}.json`).places ?? {};
    app[l] = read(`src/features/translations/data/place-names.${l}.json`);
  }
  const rows = cityRows.map((c) => ({
    kind: "city",
    id: c.ko,
    city: c.ko,
    cat: "",
    ko: c.ko,
    en: c.en,
    zh: c.zh,
    ja: c.ja,
    es: c.es,
    zh_src: c.source,
    ja_src: c.source,
  }));
  const places = [
    ...read("src/features/planner/data/places.json"),
    ...read("src/features/planner/data/added-places.json"),
  ];
  const known = new Set(regions.regions.flatMap((r) => r.cities));
  for (const p of places) {
    const name = (l) => official[l][p.id] ?? app[l][p.id] ?? "";
    const src = (l) =>
      official[l][p.id] ? "공식" : app[l][p.id] ? "앱" : "없음";
    const city = p.pickCity ?? p.locKo;
    rows.push({
      kind: "place",
      id: p.id,
      city: known.has(city) ? city : (p.locKo ?? ""),
      cat: p.cat,
      ko: p.ko,
      en: p.en,
      zh: name("zh"),
      ja: name("ja"),
      es: name("es"),
      zh_src: src("zh"),
      ja_src: src("ja"),
    });
  }
  return rows;
}

/**
 * 고친 시트와 지금 시트를 비교한다. 바뀐 칸만 돌려준다.
 * { cities: [{ko, field, from, to}], places: [{id, field, from, to, official}] }
 */
export function diffSheet(current, edited) {
  const key = (r) => `${r.kind}|${r.id}`;
  const now = new Map(current.map((r) => [key(r), r]));
  const cities = [];
  const places = [];
  for (const e of edited) {
    const c = now.get(key(e));
    if (!c) continue;
    for (const f of NAME_LANGS) {
      const to = (e[f] ?? "").trim();
      if (!to || to === c[f]) continue;
      if (e.kind === "city") {
        if (f !== "ko") cities.push({ ko: c.id, field: f, from: c[f], to });
      } else
        places.push({
          id: c.id,
          field: f,
          from: c[f],
          to,
          official: (f === "zh" || f === "ja") && c[`${f}_src`] === "공식",
        });
    }
  }
  return { cities, places };
}

/**
 * 바뀐 칸을 받는 곳별로 나눈다(장소 정본 이관 뒤).
 *   cityNames: 도시 중 · 일 · 스페인어 → 웹 city-names.csv
 *   appNames: 장소 앱 번역 이름(공식 명칭이 없는 중 · 일, 스페인어) → 웹 translations
 *   dataFixes: 장소 한국어 · 영어 → yuramit-data pending 고침(id마다 한 행, set {ko?, en?})
 *   cityEn · officialNames: yuramit-data에서 사람이 고칠 곳(도시 등록부 · 공식 중 · 일 이름)
 * @typedef {{ ko: string, field: string, from: string, to: string }} CityEdit
 * @typedef {{ id: string, field: string, from: string, to: string, official: boolean }} PlaceEdit
 * @param {{ cities: CityEdit[], places: PlaceEdit[] }} diff
 */
export function splitSheetEdits(diff) {
  /** @type {{ cityNames: CityEdit[], cityEn: CityEdit[], appNames: PlaceEdit[], dataFixes: { id: string, set: Record<string, string> }[], officialNames: PlaceEdit[] }} */
  const out = {
    cityNames: [],
    cityEn: [],
    appNames: [],
    dataFixes: [],
    officialNames: [],
  };
  for (const c of diff.cities)
    (c.field === "en" ? out.cityEn : out.cityNames).push(c);
  const byId = new Map();
  for (const p of diff.places) {
    if (p.field === "ko" || p.field === "en")
      byId.set(p.id, { ...(byId.get(p.id) ?? {}), [p.field]: p.to });
    else if (p.official) out.officialNames.push(p);
    else out.appNames.push(p);
  }
  out.dataFixes = [...byId].map(([id, set]) => ({ id, set }));
  return out;
}

/** 셸 작은따옴표 인용 */
const sh = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

/** yuramit-data에서 돌릴 고침 명령(pending, was는 도구가 지금 값으로 채운다) */
export function dataFixCommands(fixes, sheetName) {
  return fixes.map(
    (f) =>
      `python -m pipeline.place_tools.fix --id ${sh(f.id)} --field name --set ${sh(JSON.stringify(f.set))} ` +
      `--source ${sh("웹 다국어 지명 검토 시트")} --evidence ${sh(`이름 고침 — 다국어 지명 검토 시트(${sheetName})`)}`,
  );
}

function main() {
  const [cmd, file] = process.argv.slice(2);
  const dry = process.argv.includes("--dry");
  if (cmd === "export" && file) {
    const rows = currentSheet();
    writeFileSync(file, "\ufeff" + toCsv(rows), "utf8");
    console.log(`이름 시트 ${rows.length}행 → ${file}`);
    return;
  }
  if (cmd === "import" && file) {
    const edited = parseCsv(readFileSync(file, "utf8"));
    const d = diffSheet(currentSheet(), edited);
    const s = splitSheetEdits(d);
    console.log(`바뀐 칸: 도시 ${d.cities.length} · 장소 ${d.places.length}`);
    for (const x of [...d.cities, ...d.places])
      console.log(`  ${x.ko ?? x.id} ${x.field}: ${x.from} → ${x.to}`);
    if (dry) return console.log("--dry: 파일은 그대로");
    if (s.cityNames.length) {
      const path = resolve(ROOT, "scripts/data/city-names.csv");
      const rows = parseCsv(readFileSync(path, "utf8"));
      for (const x of s.cityNames) {
        const r = rows.find((y) => y.ko === x.ko);
        r[x.field] = x.to;
        r.source = "앱 번역(검토 시트)";
      }
      writeFileSync(
        path,
        toCsv(rows, ["ko", "en", "zh", "ja", "es", "source"]),
        "utf8",
      );
      console.log(
        `웹: 도시 이름 ${s.cityNames.length}칸 → scripts/data/city-names.csv (node scripts/city-names.mjs)`,
      );
    }
    for (const lang of ["zh", "ja", "es"]) {
      const edits = s.appNames.filter((x) => x.field === lang);
      if (!edits.length) continue;
      const rel = `src/features/translations/data/place-names.${lang}.json`;
      const table = read(rel);
      for (const x of edits) table[x.id] = x.to;
      writeFileSync(
        resolve(ROOT, rel),
        JSON.stringify(table, null, 2) + "\n",
        "utf8",
      );
      console.log(`웹: 장소 앱 번역 ${lang} ${edits.length}칸 → ${rel}`);
    }
    if (s.dataFixes.length) {
      const out = `${file}.yuramit-data.sh`;
      writeFileSync(
        out,
        [
          "# yuramit-data 폴더에서 돌린다. 장소 한국어 · 영어 이름 고침(pending). 판정한 뒤 accepted로 바꾸고 make places",
          ...dataFixCommands(s.dataFixes, file.split(/[\\/]/).pop()),
        ].join("\n") + "\n",
        "utf8",
      );
      console.log(
        `yuramit-data: 장소 한국어 · 영어 이름 고침 ${s.dataFixes.length}곳 → ${out}`,
      );
    }
    for (const x of s.cityEn)
      console.log(
        `yuramit-data: 도시 ${x.ko} 영어 이름 ${x.from} → ${x.to} (data/mapping/cities.json cities · names)`,
      );
    for (const x of s.officialNames)
      console.log(
        `yuramit-data: ${x.id} 공식 ${x.field} 이름 ${x.from} → ${x.to} (정본 nameZh · nameJa, 사람이 고친다)`,
      );
    console.log(
      "웹 몫은 썼다 → npm run format · npm run check. yuramit-data 몫은 그쪽 PR → make places → node scripts/pull-places.mjs",
    );
    return;
  }
  console.error(
    "사용법: node scripts/names-sheet.mjs export <out.csv> | import <edited.csv> [--dry]",
  );
  process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();

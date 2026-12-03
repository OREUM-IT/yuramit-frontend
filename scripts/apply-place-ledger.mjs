#!/usr/bin/env node
// 웹이 갖는 장소 id 키 층을 장소 원장에 맞춘다(장소 정본 이관 6단계). 원장 · 별칭 · 묘비는 yuramit-data에서 받은 파일이다
// (features/planner/data/place-aliases.json · place-tombstones.json, scripts/pull-places.mjs).
// pull-places.mjs가 받은 뒤 스스로 부른다. 혼자 돌려도 된다(여러 번 돌려도 같다).
//
// 사용법:
//   node scripts/apply-place-ledger.mjs [--dry]
//
// 대상(정본이 아니라 웹에만 있는 층. 예전에 merge-same-places.mjs(11단계에서 지움)가 합칠 때 하던 일을 옮겼다):
//   - home/data/citytour.json                         노선 placeIds
//   - home/data/popular-fallback.json                 도시별 수기 인기 장소 id(옮긴 id의 ko · en은 남긴 장소 이름으로)
//   - translations/data/place-names.{zh,ja,es}.json   앱이 옮긴 장소 이름. 공식 이름(names/data/<언어>.json places)이 있으면 앱 이름은 지운다
//   - names/data/es.json places                       스페인어 공식 이름(정본 투영에 없다. 지금 비어 있다)
//   - theme/data/extras.json                          테마 장소 칸. 테마 목록(course/data/places.json)의 행 id면 테마 층 소유라 그대로 둔다
//   - planner/data/stories.json                       한국어 장소 이름 키. 새로 합친 장소 이름의 이야기를 남긴 장소 이름으로 옮긴다
//   - src/lib/popular-match.ts                        홈 인기 관광지 수기 대조표 핀 id
//   - translations/data/names.en.json                 새로 합친 장소 · 새로 뺀 장소의 한국어 → 영어 이름을 더한다(설명 글 · 시티투어 경로 번역이 끊기지 않게.
//                                                     정본에서 빠진 장소는 place-names.en.json · 장소 en에서 사라진다)
// 규칙: 합친 id(별칭 drop)는 남긴 id(keep)로 옮기고 남긴 쪽에 값이 있으면 그 값이 이긴다. 뺀 id(묘비)는 지운다.
//   수기 대조표 핀이 뺀 장소를 가리키면 멈춘다(사람이 고른다).
//   정본에서 받은 파일(places · added-places · place-details · signgu · place-aliases · place-ledger · place-tombstones ·
//   place-names.en · names zh/ja places · regions의 regions · cities · placeCounts · 테마 장소 좌표 · 배지)은 건드리지 않는다
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as prettier from "prettier";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const F = (p) => resolve(ROOT, "src/features", p);
export const LAYER_FILES = {
  aliases: F("planner/data/place-aliases.json"),
  tombstones: F("planner/data/place-tombstones.json"),
  places: F("planner/data/places.json"),
  added: F("planner/data/added-places.json"),
  course: F("course/data/places.json"),
  citytour: F("home/data/citytour.json"),
  popularFallback: F("home/data/popular-fallback.json"),
  extras: F("theme/data/extras.json"),
  stories: F("planner/data/stories.json"),
  namesEn: F("translations/data/names.en.json"),
  popularMatch: resolve(ROOT, "src/lib/popular-match.ts"),
};
const NAME_LANGS = ["zh", "ja", "es"];
const officialFile = (lang) => F(`names/data/${lang}.json`);
const appFile = (lang) => F(`translations/data/place-names.${lang}.json`);

/** 원장으로 푼 id. 합친 id는 남긴 id, 뺀 id는 null, 나머지는 그대로 */
export function resolveId(id, aliases, removed) {
  if (removed.has(id)) return null;
  return aliases[id] ?? id;
}

/** id 목록을 푼다. 뺀 id는 빼고, 풀어서 같아진 id는 처음 자리에 한 번만 둔다 */
export function remapIdList(ids, aliases, removed) {
  const out = [];
  for (const id of ids) {
    const to = resolveId(id, aliases, removed);
    if (to !== null && !out.includes(to)) out.push(to);
  }
  return out;
}

/**
 * id 키 표(제자리). 합친 id의 값은 남긴 id에 값이 없을 때만 옮기고, 뺀 id는 지운다. 바뀐 키 수
 * @param {Record<string, unknown>} table
 * @param {Record<string, string>} aliases
 * @param {Set<string>} removed
 * @param {(id: string) => boolean} [skip] 건드리지 않을 id(테마 층 소유 행)
 */
export function remapIdKeys(table, aliases, removed, skip = () => false) {
  let changed = 0;
  for (const id of Object.keys(table)) {
    if (skip(id)) continue;
    const to = resolveId(id, aliases, removed);
    if (to === id) continue;
    const value = table[id];
    delete table[id];
    changed++;
    if (to !== null && table[to] === undefined) table[to] = value;
  }
  return changed;
}

/**
 * 앱이 옮긴 이름 표(제자리). 합친 id · 뺀 id를 remapIdKeys처럼 다루고, 공식 이름이 있는 id의 앱 이름은 지운다
 * (공식 이름이 앱 이름보다 앞이고 두 표의 id가 겹치지 않아야 한다, features/names 테스트). 바뀐 키 수
 */
export function remapAppNames(app, official, aliases, removed) {
  let changed = 0;
  for (const id of Object.keys(app)) {
    const to = resolveId(id, aliases, removed);
    if (to === id) continue;
    const value = app[id];
    delete app[id];
    changed++;
    if (to !== null && app[to] === undefined && official?.[to] === undefined)
      app[to] = value;
  }
  for (const id of Object.keys(app))
    if (official?.[id] !== undefined) {
      delete app[id];
      changed++;
    }
  return changed;
}

/** 홈 수기 인기 장소(제자리). 옮긴 장소는 남긴 장소의 이름으로, 뺀 장소는 지우고, 같은 도시에 두 번이면 앞의 것만 */
export function remapPopularFallback(data, aliases, removed, byId) {
  let changed = 0;
  for (const [city, list] of Object.entries(data.cities)) {
    const out = [];
    for (const item of list) {
      const to = resolveId(item.id, aliases, removed);
      if (to === null || out.some((x) => x.id === to)) {
        changed++;
        continue;
      }
      if (to !== item.id) {
        const keep = byId.get(to);
        out.push({
          ...item,
          id: to,
          ...(keep ? { ko: keep.ko, en: keep.en } : {}),
        });
        changed++;
      } else out.push(item);
    }
    data.cities[city] = out;
  }
  return changed;
}

/** 이야기(한국어 장소 이름 키, 제자리). 새로 합친 쌍 [{drop, keep}]의 drop 이름 이야기를 keep 이름으로 옮긴다 */
export function remapStories(stories, merged) {
  let changed = 0;
  for (const { drop, keep } of merged) {
    if (!drop?.ko || !keep?.ko || drop.ko === keep.ko) continue;
    if (stories[drop.ko] === undefined || stories[keep.ko] !== undefined)
      continue;
    stories[keep.ko] = stories[drop.ko];
    delete stories[drop.ko];
    changed++;
  }
  return changed;
}

/**
 * 받기 전 원장과 지금 원장을 비교해 이번에 새로 합친 장소 · 새로 뺀 장소와 그 이름을 구한다.
 * 이름은 받기 전 웹 장소 행(oldById)에서, 없으면 정본 places.json v2의 합친 · 뺀 행 이름(droppedNames)에서 가져온다
 * @param {{ aliases: Record<string, string>, oldAliases: Record<string, string>, removed: Set<string>, oldRemoved: Set<string>,
 *   oldById: Map<string, { ko?: string, en?: string }>, byId: Map<string, { ko?: string, en?: string }>,
 *   droppedNames?: Record<string, { ko?: string, en?: string }> }} opts
 */
export function newlyDropped({
  aliases,
  oldAliases,
  removed,
  oldRemoved,
  oldById,
  byId,
  droppedNames = {},
}) {
  const name = (id) => oldById.get(id) ?? droppedNames[id];
  const merged = Object.keys(aliases)
    .filter((drop) => oldAliases[drop] === undefined)
    .sort()
    .map((drop) => ({
      id: drop,
      drop: name(drop),
      keep: byId.get(aliases[drop]),
    }));
  const removedNow = [...removed]
    .filter((id) => !oldRemoved.has(id))
    .sort()
    .map((id) => ({ id, place: name(id) }));
  return { merged, removed: removedNow };
}

/**
 * 고유명사 영어 표(names.en.json, 한국어 → 영어)에 뺀 장소(합친 장소의 drop · 묘비)의 이름을 더한다(지운 merge-same-places.mjs에서 옮김).
 * 표에 이미 있거나 영어 이름에 한글이 섞였으면 넣지 않는다(표 순서는 그대로, 새 이름은 뒤에)
 */
export function withDroppedNames(names, dropped) {
  const out = { ...names };
  for (const p of dropped) {
    const ko = (p.ko ?? "").trim();
    const en = (p.en ?? "").trim();
    if (!ko || !en || ko === en || /[가-힣]/.test(en) || out[ko]) continue;
    out[ko] = en;
  }
  return out;
}

/** popular-match.ts 원문의 핀 id를 푼다. 뺀 장소를 가리키는 핀은 사람이 고르도록 멈춘다 */
export function remapPopularMatch(source, aliases, removed) {
  const gone = [];
  const text = source.replace(/(\bid:\s*")([^"]+)(")/g, (all, a, id, b) => {
    const to = resolveId(id, aliases, removed);
    if (to === null) {
      gone.push(id);
      return all;
    }
    return `${a}${to}${b}`;
  });
  if (gone.length)
    throw new Error(
      `src/lib/popular-match.ts 핀이 뺀 장소를 가리킨다: ${gone.join(", ")} — 핀을 지우거나 다른 장소로 고르세요`,
    );
  return text;
}

const readJson = (f) => JSON.parse(readFileSync(f, "utf8"));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** prettier 설정(.prettierrc.json)으로 맞춘 텍스트 */
export async function formatFile(file, text) {
  const options = (await prettier.resolveConfig(file)) ?? {};
  return prettier.format(text, { ...options, filepath: file });
}

/**
 * 웹 층을 지금 원장에 맞춰 쓴다. 바뀐 파일 경로 목록을 돌려준다.
 * old: 받기 전 상태 { aliases, places, tombstones } — 새로 합친 장소(names.en · 이야기)와 새로 뺀 장소(names.en)를 가린다.
 *   없으면(혼자 돌릴 때) 지금 별칭 · 묘비와 같다고 본다. tombstones는 받기 전 묘비 id 목록
 * droppedNames: id → { ko, en } 받기 전 웹에 없던 합친 · 뺀 장소 이름(정본 places.json의 merged · removed 행)
 * @param {{ old?: { aliases: Record<string, string>, places: { id: string, ko?: string, en?: string }[], tombstones?: string[] },
 *   droppedNames?: Record<string, { ko?: string, en?: string }>, dry?: boolean }} [opts]
 */
export async function applyPlaceLedger({
  old,
  droppedNames = {},
  dry = false,
} = {}) {
  const aliases = readJson(LAYER_FILES.aliases);
  const removed = new Set(Object.keys(readJson(LAYER_FILES.tombstones)));
  const places = [
    ...readJson(LAYER_FILES.places),
    ...readJson(LAYER_FILES.added),
  ];
  const byId = new Map(places.map((p) => [p.id, p]));
  const { merged, removed: removedNow } = newlyDropped({
    aliases,
    oldAliases: old?.aliases ?? aliases,
    removed,
    oldRemoved: old?.tombstones ? new Set(old.tombstones) : removed,
    oldById: new Map((old?.places ?? []).map((p) => [p.id, p])),
    byId,
    droppedNames,
  });

  const writes = [];
  const json = (file, before, after) => {
    if (!same(before, after))
      writes.push([file, JSON.stringify(after, null, 2) + "\n"]);
  };

  // 시티투어 노선
  const citytour = readJson(LAYER_FILES.citytour);
  json(
    LAYER_FILES.citytour,
    citytour,
    citytour.map((r) =>
      Array.isArray(r.placeIds)
        ? { ...r, placeIds: remapIdList(r.placeIds, aliases, removed) }
        : r,
    ),
  );

  // 홈 수기 인기 장소
  const fallback = readJson(LAYER_FILES.popularFallback);
  const fallbackNew = structuredClone(fallback);
  remapPopularFallback(fallbackNew, aliases, removed, byId);
  json(LAYER_FILES.popularFallback, fallback, fallbackNew);

  // 이름 표: 공식(names/data, zh · ja는 정본이라 읽기만) · 앱(translations)
  for (const lang of NAME_LANGS) {
    const offFile = officialFile(lang);
    const off = readJson(offFile);
    if (lang === "es") {
      const offNew = structuredClone(off);
      remapIdKeys((offNew.places ??= {}), aliases, removed);
      json(offFile, off, offNew);
      off.places = offNew.places;
    }
    const app = readJson(appFile(lang));
    const appNew = { ...app };
    remapAppNames(appNew, off.places ?? {}, aliases, removed);
    json(appFile(lang), app, appNew);
  }

  // 테마 장소 칸: 테마 목록의 행 id는 테마 층 소유
  const course = readJson(LAYER_FILES.course);
  const extras = readJson(LAYER_FILES.extras);
  const extrasNew = structuredClone(extras);
  for (const [slug, table] of Object.entries(extrasNew)) {
    const rows = new Set((course[slug] ?? []).map((p) => p.id));
    remapIdKeys(table, aliases, removed, (id) => rows.has(id));
  }
  json(LAYER_FILES.extras, extras, extrasNew);

  // 이야기: 새로 합친 장소만. 고유명사 영어 표: 새로 합친 장소와 새로 뺀 장소
  const stories = readJson(LAYER_FILES.stories);
  const storiesNew = { ...stories };
  remapStories(storiesNew, merged);
  json(LAYER_FILES.stories, stories, storiesNew);
  const namesEn = readJson(LAYER_FILES.namesEn);
  json(
    LAYER_FILES.namesEn,
    namesEn,
    withDroppedNames(
      namesEn,
      [...merged.map((m) => m.drop), ...removedNow.map((r) => r.place)].filter(
        Boolean,
      ),
    ),
  );

  // 홈 인기 관광지 수기 대조표(TS 원문)
  const match = readFileSync(LAYER_FILES.popularMatch, "utf8");
  const matchNew = remapPopularMatch(match, aliases, removed);
  if (matchNew !== match) writes.push([LAYER_FILES.popularMatch, matchNew]);

  const done = [];
  /** @type {Record<string, string>} 파일 → 쓴(--dry면 쓸) 텍스트 */
  const texts = {};
  for (const [file, text] of writes) {
    const formatted = await formatFile(file, text);
    if (!dry) writeFileSync(file, formatted, "utf8");
    done.push(file);
    texts[file] = formatted;
  }
  for (const m of merged)
    if (!m.drop)
      console.warn(
        `주의: 새로 합친 ${m.id}의 이름을 몰라 names.en.json · 이야기를 옮기지 않았다`,
      );
  for (const r of removedNow)
    if (!r.place)
      console.warn(
        `주의: 새로 뺀 ${r.id}의 이름을 몰라 names.en.json에 더하지 않았다`,
      );
  return {
    changed: done,
    merged: merged.map((m) => m.id),
    removed: removedNow.map((r) => r.id),
    texts,
  };
}

async function main() {
  const dry = process.argv.includes("--dry");
  const { changed } = await applyPlaceLedger({ dry });
  for (const f of changed) console.log(`${dry ? "[dry] " : ""}고침 ${f}`);
  console.log(
    `원장에 맞춘 웹 층 ${changed.length}개${changed.length ? "" : " (바뀐 것 없음)"}`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();

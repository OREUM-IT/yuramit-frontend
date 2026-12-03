#!/usr/bin/env node
// 멈춤(장소 정본 이관 6단계, 2026-12): 장소 영어 이름(places.json en)과 앱이 만든 영어 이름 표(place-names.en.json)는
// yuramit-data 정본(nameEn · nameEnSource=app)에서 scripts/pull-places.mjs로 받는다. 실행하면 안내만 내고 멈춘다.
// 아래 함수는 옛 규칙 기록이다(11단계에서 지운다):
// 투어 플래너 장소의 영어 이름 채우기. 원천(PoC · data-server)에 영어 이름이 없어 한국어가 그대로 들어간 장소(en = ko 또는 한글이 섞인 en)에
// 앱이 만든 영어 이름(src/features/translations/data/place-names.en.json, 장소 id → 영어)을 넣는다.
// 원천에 영어 이름이 있는 장소는 건드리지 않는다.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { movedToYuramitData } from "./lib/moved.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TABLE = resolve(
  ROOT,
  "src/features/translations/data/place-names.en.json",
);
const HANGUL = /[ㄱ-ㆎ가-힣]/;

/** 영어 이름이 없는 장소인지(원천이 en에 한국어 이름을 넣었거나 한글이 섞였다) */
export function needsEnglishName(place) {
  return !place.en || place.en === place.ko || HANGUL.test(place.en);
}

/** places의 en을 번역 표로 채운다(제자리). 채운 수와 표에 없는 장소 id를 돌려준다 */
export function fillPlaceNames(places) {
  const table = JSON.parse(readFileSync(TABLE, "utf8"));
  let filled = 0;
  const missing = [];
  for (const p of places) {
    if (!needsEnglishName(p)) continue;
    const en = table[p.id];
    if (en && !HANGUL.test(en)) {
      p.en = en;
      filled++;
    } else missing.push(p.id);
  }
  return { filled, missing };
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  movedToYuramitData(
    "scripts/place-names.mjs",
    '앱이 만든 영어 이름(nameEnSource=app)은 make place-fix ID=<id> FIELD=name SET=\'{"en": "…"}\' … 로 고치고, web/translations/place-names.en.json으로 받는다',
  );

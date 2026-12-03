import { describe, expect, it } from "vitest";
import themePlaces from "../course/data/places.json";
import addedPlaces from "../planner/data/added-places.json";
import details from "../planner/data/place-details.json";
import plannerPlaces from "../planner/data/places.json";
import type { PlannerPlaceDetail } from "../planner/place-detail";
import sources from "../translations/data/sources.json";
import { sourceText } from "../translations/text";
import extras from "./data/extras.json";
import type { PlaceExtra } from "./theme-data";

// 테마 장소 칸의 좌표 기준(extras.json src, PoC srcKo · srcEn)은 같은 id의 장소 상세(place-details.json src,
// pull-places로 받은 정본 투영 = yuramit-data places.json sourceKo · sourceEn)와 같은 글이다. 테마 목록의 좌표도 같은 id면
// 정본 값이라(pull-places course 합치기) 두 시트가 같은 점을 보이므로, 그 점을 얻은 방법도 같게 적는다.
// yuramit-data 8단계가 Android 좌표를 받은 장소는 정본 src 끝 조각을 그 고침의 출처 · 정밀도 문구
// (pipeline/place_tools/android.py COORD_BASIS)로 바꿨다. 테마 칸이 옛 글(「… 주소 기반 좌표」 등)을 들고 있으면
// 테마 시트만 고치기 전 좌표의 근거를 보인다.
// 정본 상세가 없는 테마 층 소유 행(합친 id)은 좌표도 웹이 가진 값이라 정본과 비교할 것이 없다. 그중 웹이 Android 좌표
// 고침을 직접 넣은 행은 같은 규칙으로 그 고침의 문구를 적는다(THEME_OWNED_ANDROID)

const DETAILS = details as Readonly<Record<string, PlannerPlaceDetail>>;
const EXTRAS = extras as Readonly<
  Record<string, Readonly<Record<string, PlaceExtra>>>
>;
const THEMES = themePlaces as Readonly<
  Record<string, readonly { id: string; lat: number; lng: number }[]>
>;
const PLANNER = new Map(
  [...plannerPlaces, ...addedPlaces].map((p) => [p.id, p] as const),
);
const SOURCES = sources as Readonly<
  Record<string, Readonly<Record<string, string>>>
>;

/** COORD_BASIS 한국어 → 영어(yuramit-data android.py, 번역은 sources.json) */
const COORD_BASIS: Readonly<Record<string, string>> = {
  "Overture 장소 좌표": "Overture Maps place coordinates",
  "Overture 장소 기준 대략 위치":
    "Approximate location from an Overture Maps place",
  "앱 점검 좌표": "App-checked coordinates",
  "앱 점검 기준 대략 위치": "App-checked approximate location",
};
/** Android 좌표를 받았지만 Android 글자 고침이 src를 직접 고쳐 그 글이 새 좌표의 근거인 테마 장소(yuramit-data docs/pipeline.md) */
const SRC_BY_TEXT = ["na4", "ywx7", "ywx9", "gjx20", "jdx72"];
/**
 * 테마 층 소유 행 중 지금 좌표가 Android 좌표 고침인 것. yuramit-data 8단계 판정표(places/review/android-fixes.csv)가
 * 테마 층 소유 행이라 rejected로 웹 몫에 넘긴 테마 목록 좌표 고침을 9단계 웹(6848a86)이 course/data/places.json에 직접 넣었다.
 * 그 고침은 고친 점이 Overture 장소 점 그대로가 아니고 정밀도가 exact라, yuramit-data coord_basis_src를 이 행의 옛 src
 * (「… 주소 기반 좌표」 · 「Address-based: …」, 명단 조각 없음)에 돌리면 「앱 점검 좌표」 · 「App-checked coordinates」다.
 * 고친 점은 남긴 장소 kd9의 Android 고침과 같은 점이고, kd9의 정본 src도 같은 문구다.
 * 이 행의 좌표를 다시 고치면 src도 새 좌표를 얻은 방법으로 고치고 이 표를 고친다
 */
const THEME_OWNED_ANDROID: Readonly<
  Record<
    string,
    {
      slug: string;
      lat: number;
      lng: number;
      src: { ko: string; en?: string };
    }
  >
> = {
  kdx10: {
    slug: "kpop-demon-hunters",
    lat: 37.58053,
    lng: 127.03748,
    src: { ko: "앱 점검 좌표", en: "App-checked coordinates" },
  },
};

const last = (s: string | undefined) => s?.split(" · ").at(-1);
const isBasis = (s: string | undefined) =>
  s !== undefined && Object.hasOwn(COORD_BASIS, s);

/** [테마, id, 테마 칸] — 정본 장소 상세가 있는 것만 */
const CANONICAL = Object.entries(EXTRAS).flatMap(([slug, table]) =>
  Object.entries(table).flatMap(([id, e]) =>
    DETAILS[id] ? [[slug, id, e] as const] : [],
  ),
);
/** 정본 src 끝 조각이 COORD_BASIS 한국어 문구인 테마 장소 */
const ANDROID = CANONICAL.filter(([, id]) =>
  isBasis(last(DETAILS[id].src?.ko)),
);
/** [테마, id, 테마 칸] — 정본 장소 상세가 없는 테마 층 소유 행 */
const THEME_OWNED = Object.entries(EXTRAS).flatMap(([slug, table]) =>
  Object.entries(table).flatMap(([id, e]) =>
    DETAILS[id] ? [] : [[slug, id, e] as const],
  ),
);
/** [테마, id, 테마 칸, COORD_BASIS 한국어 문구] — 테마 시트의 좌표 기준 줄이 Android 고침의 문구를 보여야 하는 곳 */
const SHEET_BASIS = [
  ...ANDROID.map(
    ([slug, id, e]) => [slug, id, e, last(DETAILS[id].src?.ko)!] as const,
  ),
  ...THEME_OWNED.flatMap(([slug, id, e]) =>
    Object.hasOwn(THEME_OWNED_ANDROID, id)
      ? [[slug, id, e, THEME_OWNED_ANDROID[id].src.ko] as const]
      : [],
  ),
];

describe("테마 장소 좌표 기준은 정본 장소 상세와 같다", () => {
  it("같은 id의 좌표가 정본 값이다(테마 층 소유 행은 정본 상세가 없다)", () => {
    const off: string[] = [];
    for (const [slug, id] of CANONICAL) {
      const t = THEMES[slug].find((p) => p.id === id);
      const p = PLANNER.get(id);
      if (!t || !p || t.lat !== p.lat || t.lng !== p.lng)
        off.push(`${slug}/${id}`);
    }
    expect(CANONICAL.length).toBe(351);
    expect(off).toEqual([]);
  });

  it("src가 정본 src와 같다", () => {
    const diff = CANONICAL.filter(
      ([, id, e]) => JSON.stringify(e.src) !== JSON.stringify(DETAILS[id].src),
    ).map(([slug, id]) => `${slug}/${id}`);
    expect(diff.slice(0, 5)).toEqual([]);
  });

  it("정본 상세가 있는 테마 장소 중 Android 좌표를 받은 78곳: 73곳은 정본과 같은 COORD_BASIS 문구로 끝나고, 5곳은 글자 고침이 쓴 글 그대로다", () => {
    const wrong: string[] = [];
    for (const [slug, id, e] of ANDROID) {
      const ko = last(DETAILS[id].src?.ko)!;
      if (last(e.src?.ko) !== ko) wrong.push(`${slug}/${id} ko`);
      // 영어는 정본에 있는 곳만 영어 문구(없으면 비운 채)
      const en = DETAILS[id].src?.en;
      if (en ? last(e.src?.en) !== COORD_BASIS[ko] : e.src?.en !== undefined)
        wrong.push(`${slug}/${id} en`);
    }
    expect(ANDROID.length).toBe(73);
    expect(wrong).toEqual([]);
    for (const id of SRC_BY_TEXT) {
      const hit = CANONICAL.find(([, i]) => i === id);
      expect(hit, id).toBeDefined();
      expect(hit![2].src, id).toEqual(DETAILS[id].src);
      expect(isBasis(last(hit![2].src?.ko)), id).toBe(false);
    }
  });

  it("테마 층 소유 행 4곳: Android 좌표를 받은 kdx10은 그 고침의 COORD_BASIS 문구이고, 나머지 3곳에는 그 문구가 없다", () => {
    expect(THEME_OWNED.map(([, id]) => id).sort()).toEqual([
      "bcx30",
      "jdx50",
      "kdx10",
      "kdx47",
    ]);
    for (const [id, want] of Object.entries(THEME_OWNED_ANDROID)) {
      // 표가 COORD_BASIS 짝(한국어 → 영어)을 적었는지
      expect(isBasis(want.src.ko), id).toBe(true);
      if (want.src.en !== undefined)
        expect(want.src.en, id).toBe(COORD_BASIS[want.src.ko]);
      // 좌표가 그 Android 고침의 점이고(다시 고쳤으면 src와 이 표를 고친다), 테마 칸 src가 그 고침의 문구다
      const t = THEMES[want.slug].find((p) => p.id === id);
      expect(t && [t.lat, t.lng], id).toEqual([want.lat, want.lng]);
      expect(EXTRAS[want.slug][id]?.src, id).toEqual(want.src);
    }
    const phrases = [
      ...Object.keys(COORD_BASIS),
      ...Object.values(COORD_BASIS),
    ];
    const hits = THEME_OWNED.filter(
      ([, id, e]) =>
        !Object.hasOwn(THEME_OWNED_ANDROID, id) &&
        phrases.some((p) => e.src?.ko?.includes(p) || e.src?.en?.includes(p)),
    ).map(([slug, id]) => `${slug}/${id}`);
    expect(hits).toEqual([]);
  });

  it.each(["ko", "en", "zh", "ja", "es"])(
    "%s: Android 좌표를 받은 테마 장소 74곳(정본 73 · 테마 층 kdx10)의 테마 시트 좌표 기준 줄에 그 언어 문구가 보인다",
    (locale) => {
      const lost: string[] = [];
      for (const [slug, id, e, ko] of SHEET_BASIS) {
        // ThemePlaceSheet: 한국어 화면은 원문(ko → en), 외국어 화면은 테마 페이지가 sourceText로 옮긴 글
        const shown =
          locale === "ko"
            ? (e.src?.ko ?? e.src?.en)
            : sourceText(e.src, locale);
        const want = locale === "ko" ? ko : SOURCES[ko][locale];
        if (!shown?.split(" · ").includes(want)) lost.push(`${slug}/${id}`);
      }
      expect(SHEET_BASIS.length).toBe(74);
      expect(lost).toEqual([]);
    },
  );
});

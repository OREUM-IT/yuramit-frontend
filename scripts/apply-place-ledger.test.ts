import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  LAYER_FILES,
  applyPlaceLedger,
  newlyDropped,
  remapAppNames,
  remapIdKeys,
  remapIdList,
  remapPopularFallback,
  remapPopularMatch,
  remapStories,
  resolveId,
  withDroppedNames,
} from "./apply-place-ledger.mjs";
import addedPlaces from "../src/features/planner/data/added-places.json";
import placeAliases from "../src/features/planner/data/place-aliases.json";
import places from "../src/features/planner/data/places.json";
import tombstones from "../src/features/planner/data/place-tombstones.json";
import namesEn from "../src/features/translations/data/names.en.json";
import citytour from "../src/features/home/data/citytour.json";
import popularFallback from "../src/features/home/data/popular-fallback.json";
import { POPULAR_MATCH } from "../src/lib/popular-match";
import { CITYTOUR_MATCH } from "../src/features/home/citytour-match";

const aliases = { d1: "k1", d2: "k2" } as Record<string, string>;
const removed = new Set(["gone"]);

describe("apply-place-ledger: 웹 전용 id 키 층을 원장에 맞춘다", () => {
  it("resolveId · remapIdList: 합친 id는 남긴 id, 뺀 id는 뺀다, 같아진 id는 처음 자리에 한 번", () => {
    expect(resolveId("d1", aliases, removed)).toBe("k1");
    expect(resolveId("gone", aliases, removed)).toBeNull();
    expect(resolveId("x", aliases, removed)).toBe("x");
    expect(
      remapIdList(["k1", "x", "d1", "gone", "d2"], aliases, removed),
    ).toEqual(["k1", "x", "k2"]);
  });

  it("remapIdKeys: 남긴 id에 값이 있으면 그 값이 이기고, 건너뛸 id는 그대로", () => {
    const t: Record<string, string> = {
      d1: "drop",
      k1: "keep",
      d2: "only",
      gone: "g",
      own: "o",
    };
    expect(
      remapIdKeys(
        t,
        { ...aliases, own: "k1" },
        removed,
        (id: string) => id === "own",
      ),
    ).toBe(3);
    expect(t).toEqual({ k1: "keep", own: "o", k2: "only" });
  });

  it("remapAppNames: 공식 이름이 있는 id의 앱 이름은 지운다(두 표의 id가 겹치지 않는다)", () => {
    const app: Record<string, string> = {
      d1: "应用d",
      d2: "应用2",
      x: "应用x",
      gone: "g",
    };
    expect(
      remapAppNames(app, { k1: "官方", x: "官方x" }, aliases, removed),
    ).toBe(4);
    expect(app).toEqual({ k2: "应用2" });
  });

  it("remapPopularFallback: 옮긴 장소는 남긴 장소 이름으로, 뺀 장소와 같아진 장소는 뺀다", () => {
    const data = {
      date: "d",
      cities: {
        서울: [
          { id: "d1", ko: "옛", en: "Old", evidence: "1위" },
          { id: "k1", ko: "새", en: "New", evidence: "2위" },
          { id: "gone", ko: "뺌", en: "Gone", evidence: "3위" },
          { id: "x", ko: "그대로", en: "Same", evidence: "4위" },
        ],
      },
    };
    const byId = new Map([["k1", { ko: "새", en: "New" }]]);
    expect(remapPopularFallback(data, aliases, removed, byId)).toBe(3);
    expect(data.cities.서울).toEqual([
      { id: "k1", ko: "새", en: "New", evidence: "1위" },
      { id: "x", ko: "그대로", en: "Same", evidence: "4위" },
    ]);
  });

  it("remapStories: 새로 합친 장소 이름의 이야기를 남긴 장소 이름으로 옮긴다(남긴 쪽이 있으면 그대로)", () => {
    const s: Record<string, { t: string }> = {
      옛이름: { t: "a" },
      둘: { t: "b" },
      하나: { t: "c" },
    };
    expect(
      remapStories(s, [
        { drop: { ko: "옛이름" }, keep: { ko: "새이름" } },
        { drop: { ko: "둘" }, keep: { ko: "하나" } },
      ]),
    ).toBe(1);
    expect(s).toEqual({ 새이름: { t: "a" }, 둘: { t: "b" }, 하나: { t: "c" } });
  });

  it("withDroppedNames: 표에 없는 뺀 장소 이름만 더하고 한글 섞인 영어는 넣지 않는다", () => {
    expect(
      withDroppedNames({ 서울숲: "Seoul Forest" }, [
        { ko: "서울숲", en: "Seoul Forest Park" },
        { ko: "장릉", en: "Yeongwol Jangneung Royal Tomb" },
        { ko: "황남빵", en: "황남빵" },
        { ko: "전등사", en: "Jeondeungsa 사" },
      ]),
    ).toEqual({
      서울숲: "Seoul Forest",
      장릉: "Yeongwol Jangneung Royal Tomb",
    });
  });

  it("newlyDropped: 받기 전 원장에 없던 합친 id · 뺀 id만 고르고, 이름은 받기 전 웹 행 → 정본 v2 행 순으로 찾는다", () => {
    const res = newlyDropped({
      aliases: { d1: "k1", d2: "k2", d3: "k1" },
      oldAliases: { d1: "k1" },
      removed: new Set(["gone", "anim", "v2only"]),
      oldRemoved: new Set(["gone"]),
      oldById: new Map([
        ["d2", { ko: "둘", en: "Two" }],
        ["anim", { ko: "애니메이션박물관", en: "Animation Museum" }],
      ]),
      byId: new Map([
        ["k1", { ko: "하나", en: "One" }],
        ["k2", { ko: "둘째", en: "Second" }],
      ]),
      droppedNames: {
        d3: { ko: "셋", en: "Three" },
        v2only: { ko: "정본에만", en: "Only In Data" },
        anim: { ko: "무시", en: "Ignored" },
      },
    });
    expect(res.merged).toEqual([
      {
        id: "d2",
        drop: { ko: "둘", en: "Two" },
        keep: { ko: "둘째", en: "Second" },
      },
      {
        id: "d3",
        drop: { ko: "셋", en: "Three" },
        keep: { ko: "하나", en: "One" },
      },
    ]);
    expect(res.removed).toEqual([
      { id: "anim", place: { ko: "애니메이션박물관", en: "Animation Museum" } },
      { id: "v2only", place: { ko: "정본에만", en: "Only In Data" } },
    ]);
  });

  it("새로 뺀 장소(새 묘비)의 한국어 → 영어 이름이 names.en.json 끝에 들어간다(시티투어 경로 번역이 끊기지 않게)", async () => {
    const id = Object.keys(tombstones).sort()[0];
    const ko = "시험용 새로 뺀 장소";
    expect(namesEn).not.toHaveProperty(ko);
    const res = await applyPlaceLedger({
      old: {
        aliases: placeAliases,
        places: [
          ...places,
          ...addedPlaces,
          { id, ko, en: "Test Removed Place" },
        ],
        tombstones: Object.keys(tombstones).filter((t) => t !== id),
      },
      dry: true,
    });
    expect(res.removed).toEqual([id]);
    expect(res.merged).toEqual([]);
    expect(res.changed).toEqual([LAYER_FILES.namesEn]);
    const next = JSON.parse(res.texts[LAYER_FILES.namesEn]);
    expect(Object.keys(next)).toEqual([...Object.keys(namesEn), ko]);
    expect(next[ko]).toBe("Test Removed Place");
  });

  it("remapPopularMatch: 핀 id를 풀고, 뺀 장소를 가리키면 멈춘다", () => {
    const src = '[{ city: "서울", name: "가", id: "d1", note: "n" }]';
    expect(remapPopularMatch(src, aliases, removed)).toBe(
      '[{ city: "서울", name: "가", id: "k1", note: "n" }]',
    );
    expect(() => remapPopularMatch('{ id: "gone" }', aliases, removed)).toThrow(
      /뺀 장소를 가리킨다: gone/,
    );
  });

  it("지금 웹 층은 원장에 맞춰져 있다(다시 돌려도 바뀌는 파일이 없다)", async () => {
    const res = await applyPlaceLedger({ dry: true });
    expect(res.changed).toEqual([]);
    expect(res.merged).toEqual([]);
    expect(res.removed).toEqual([]);
  });

  it("[교차 참조] 시티투어 · 홈 수기 인기 장소 · 인기 대조표 핀은 모두 지금 장소다", () => {
    const ids = new Set([...places, ...addedPlaces].map((p) => p.id));
    for (const r of citytour as { placeIds?: string[] }[])
      for (const id of r.placeIds ?? []) expect(ids.has(id), id).toBe(true);
    for (const list of Object.values(popularFallback.cities))
      for (const p of list) expect(ids.has(p.id), p.id).toBe(true);
    for (const p of POPULAR_MATCH) expect(ids.has(p.id), p.id).toBe(true);
  });

  it("[교차 참조] 시티투어 경유지 대조 표(CITYTOUR_MATCH)의 장소 이름은 모두 지금 장소 이름이다(이름 키라 원장 정리가 옮기지 않는다)", () => {
    const names = new Set([...places, ...addedPlaces].map((p) => p.ko));
    for (const [stop, name] of Object.entries(CITYTOUR_MATCH))
      expect(names.has(name), `${stop} → ${name}`).toBe(true);
  });
});

describe("pull-places가 apply-place-ledger를 부른다", () => {
  it("받은 뒤 원장 정리를 돌리고, 받기 전 별칭 · 장소 · 묘비와 정본의 합친 · 뺀 행 이름을 넘긴다", () => {
    const src = readFileSync(
      new URL("./pull-places.mjs", import.meta.url),
      "utf8",
    );
    expect(src).toMatch(/applyPlaceLedger\(\{ old, droppedNames \}\)/);
    expect(src).toMatch(/tombstones: Object\.keys\(/);
    expect(src).toMatch(/p\.status === "merged" \|\| p\.status === "removed"/);
  });
});

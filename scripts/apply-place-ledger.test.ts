import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  applyPlaceLedger,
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
import places from "../src/features/planner/data/places.json";
import citytour from "../src/features/home/data/citytour.json";
import popularFallback from "../src/features/home/data/popular-fallback.json";
import { POPULAR_MATCH } from "../src/lib/popular-match";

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
  });

  it("[교차 참조] 시티투어 · 홈 수기 인기 장소 · 인기 대조표 핀은 모두 지금 장소다", () => {
    const ids = new Set([...places, ...addedPlaces].map((p) => p.id));
    for (const r of citytour as { placeIds?: string[] }[])
      for (const id of r.placeIds ?? []) expect(ids.has(id), id).toBe(true);
    for (const list of Object.values(popularFallback.cities))
      for (const p of list) expect(ids.has(p.id), p.id).toBe(true);
    for (const p of POPULAR_MATCH) expect(ids.has(p.id), p.id).toBe(true);
  });
});

describe("pull-places가 apply-place-ledger를 부른다", () => {
  it("받은 뒤 원장 정리를 돌리고, 받기 전 별칭 · 장소를 넘긴다", () => {
    const src = readFileSync(
      new URL("./pull-places.mjs", import.meta.url),
      "utf8",
    );
    expect(src).toMatch(/applyPlaceLedger\(\{ old, droppedNames \}\)/);
  });
});

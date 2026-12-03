import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCsv } from "./lib/csv.mjs";
import {
  applyCourseCoords,
  applyFixes,
  applyNameFixes,
  placeCounts,
} from "./apply-place-fixes.mjs";
import addedPlaces from "../src/features/planner/data/added-places.json";
import places from "../src/features/planner/data/places.json";
import regions from "../src/features/planner/data/regions.json";
import ledger from "../src/features/planner/data/place-ledger.json";

const fixes = parseCsv(
  readFileSync(new URL("./data/place-fixes.csv", import.meta.url), "utf8"),
);
const all = [...places, ...addedPlaces] as {
  id: string;
  locKo: string;
  pickCity?: string;
  lat: number;
  lng: number;
}[];

// 표(place-fixes.csv)대로 데이터에 들어가 있는지 보던 테스트(플래너 · 테마 코스 좌표)는 장소 정본 이관(6단계)으로
// scripts/pull-places.test.ts(받은 파일의 sha가 DATA_VERSION과 같다)로 바꿨다. 고침 사슬은 이제 yuramit-data places/fixes.csv다
describe("장소 도시 · 좌표 수정 표", () => {
  it("수정 표의 id는 모두 원장에 있다(이관 전 기록. 원장은 줄지 않는다)", () => {
    const ids = new Set(ledger.map((r) => r.id));
    expect(fixes.length).toBeGreaterThan(0);
    for (const f of fixes) expect(ids.has(f.id), f.id).toBe(true);
  });

  it("테마 코스 좌표 덮기는 여러 번 해도 같다", () => {
    const xs = { t: [{ id: "a", lat: 1, lng: 2 }] };
    expect(applyCourseCoords(xs, [{ id: "a", lat: "3", lng: "4" }])).toBe(1);
    expect(applyCourseCoords(xs, [{ id: "a", lat: "3", lng: "4" }])).toBe(0);
    expect(xs.t[0]).toEqual({ id: "a", lat: 3, lng: 4 });
  });

  it("이름 열이 있으면 장소 이름과 옮긴 이름 표를 고친다(주왕산온천관광호텔)", () => {
    const xs = [{ id: "a", ko: "옛 이름", en: "Old", locKo: "청송" }];
    const fix = { id: "a", ko: "새 이름", en: "New", zh: "新" };
    expect(applyFixes(xs, [fix], regions)).toBe(1);
    expect(xs[0]).toMatchObject({ ko: "새 이름", en: "New", locKo: "청송" });
    const zh = { a: "旧", b: "乙" };
    expect(applyNameFixes(zh, [fix], "zh")).toBe(1);
    expect(applyNameFixes(zh, [fix], "ja")).toBe(0);
    expect(zh).toEqual({ a: "新", b: "乙" });
    const p = (all as { id: string; ko?: string }[]).find(
      (q) => q.id === "rs284",
    );
    expect(p?.ko).toBe("주왕산온천관광호텔");
  });

  it("도시를 바꾸면 권역도 그 도시 것으로, 장소 수는 pickCity로 센다", () => {
    const xs = [
      {
        id: "a",
        locKo: "대전",
        pickCity: "대전",
        macro: "chungcheong",
        lat: 1,
        lng: 2,
      },
    ];
    expect(
      applyFixes(xs, [{ id: "a", city: "화성", lat: "", lng: "" }], regions),
    ).toBe(1);
    expect(xs[0]).toMatchObject({
      locKo: "화성",
      pickCity: "화성",
      macro: "capital",
    });
    expect(placeCounts(xs)).toEqual({ 화성: 1 });
    expect(regions.placeCounts).toEqual(placeCounts(all));
  });
});

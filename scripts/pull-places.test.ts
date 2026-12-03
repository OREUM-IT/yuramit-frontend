import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  canonicalPart,
  courseFields,
  DATA_VERSION_FILE,
  dataVersion,
  mergeInto,
  sha256,
  TARGETS,
  themeOwnedIds,
} from "./pull-places.mjs";

const root = new URL("../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8");
const dv = JSON.parse(read(DATA_VERSION_FILE)) as {
  tag: string | null;
  commit: string;
  inputsSha: string;
  files: Record<string, { target: string; sha256: string }>;
};
const ledger = JSON.parse(
  read("src/features/planner/data/place-ledger.json"),
) as { id: string; status: string }[];

// 장소 정본 이관 6단계: 장소 파일은 yuramit-data에서 받는다(scripts/pull-places.mjs).
// 예전 데이터 일치 테스트(지운 merge-same-places · apply-place-fixes의 「표대로 데이터에 들어가 있다」)를 이것으로 바꿨다.
// 받은 파일을 손으로 고치면 여기서 실패한다 → yuramit-data에서 고치고 다시 받는다
describe("yuramit-data에서 받은 장소 파일(DATA_VERSION.json)", () => {
  it("DATA_VERSION은 커밋 · inputsSha · 투영 파일 12개와 그 자리를 적는다", () => {
    expect(dv.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(dv.inputsSha).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.keys(dv.files)).toEqual(Object.keys(TARGETS).sort());
    for (const [rel, f] of Object.entries(dv.files)) {
      expect(f.target, rel).toBe(TARGETS[rel as keyof typeof TARGETS].target);
      expect(f.sha256, rel).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it.each(Object.keys(TARGETS).sort())(
    "%s: 이 리포 파일에서 다시 뽑은 정본 몫의 sha256이 DATA_VERSION과 같다",
    async (rel) => {
      const { target, sha256: want } = dv.files[rel];
      const part = await canonicalPart(rel, read(target), ledger);
      expect(sha256(Buffer.from(part, "utf8"))).toBe(want);
    },
  );

  it("통째로 받는 파일은 포매터가 건드리지 않는다(.prettierignore)", () => {
    const ignored = read(".prettierignore").split("\n");
    for (const spec of Object.values(TARGETS) as {
      target: string;
      keys?: string[];
      merge?: string;
    }[])
      expect(ignored.includes(spec.target), spec.target).toBe(
        !spec.keys && !spec.merge,
      );
  });

  it("테마 층 소유 행은 합친 id 4곳(kdx10 · kdx47 · jdx50 · bcx30)이다", () => {
    const course = JSON.parse(read("src/features/course/data/places.json"));
    expect([...themeOwnedIds(course, ledger)].sort()).toEqual([
      "bcx30",
      "jdx50",
      "kdx10",
      "kdx47",
    ]);
  });
});

describe("pull-places 합치기", () => {
  it("course: 같은 id 행의 좌표 · 배지만 덮고, 테마 층 소유 행과 다른 필드는 그대로", () => {
    const web = {
      t: [
        {
          id: "a",
          ko: "가",
          lat: 1,
          lng: 2,
          k100: false,
          un: false,
          bf: false,
        },
        {
          id: "own",
          ko: "옛",
          lat: 5,
          lng: 6,
          k100: true,
          un: false,
          bf: false,
        },
      ],
      u: [
        {
          id: "a",
          ko: "가",
          lat: 1,
          lng: 2,
          k100: false,
          un: false,
          bf: false,
        },
      ],
    };
    const fields = { a: { lat: 3, lng: 4, k100: true, un: false, bf: true } };
    const out = JSON.parse(
      mergeInto(
        "web/course/places.fields.json",
        JSON.stringify(fields),
        JSON.stringify(web),
      ),
    );
    expect(out.t[0]).toEqual({ id: "a", ko: "가", ...fields.a });
    expect(out.u[0]).toEqual({ id: "a", ko: "가", ...fields.a });
    expect(out.t[1]).toEqual(web.t[1]);
    const status = [
      { id: "a", status: "active" },
      { id: "own", status: "merged" },
    ];
    expect(courseFields(out, themeOwnedIds(out, status))).toEqual(fields);
    expect(() =>
      mergeInto(
        "web/course/places.fields.json",
        JSON.stringify({ zz: fields.a }),
        JSON.stringify(web),
      ),
    ).toThrow(/테마 목록에 없는 id zz/);
  });

  it("regions: regions · cities · placeCounts만 바꾸고 hubs · origins와 키 순서는 웹 것", () => {
    const web = {
      regions: [{ key: "r", cities: ["가"] }],
      cities: { 가: { en: "Ga" } },
      hubs: { 가: { ko: "역" } },
      origins: { o: { ko: "출발" } },
      placeCounts: { 가: 1 },
    };
    const core = {
      regions: [{ key: "r", cities: ["가", "나"] }],
      cities: { 가: { en: "Ga" }, 나: { en: "Na" } },
      placeCounts: { 가: 1, 나: 2 },
    };
    const out = JSON.parse(
      mergeInto(
        "web/planner/regions.core.json",
        JSON.stringify(core),
        JSON.stringify(web),
      ),
    );
    expect(Object.keys(out)).toEqual(Object.keys(web));
    expect(out).toEqual({ ...web, ...core });
  });

  it("names: places만 정본이다", () => {
    const web = {
      regions: { r: "区" },
      cities: { 가: "加" },
      places: { a: "旧" },
    };
    const out = JSON.parse(
      mergeInto(
        "web/names/zh.places.json",
        JSON.stringify({ b: "新" }),
        JSON.stringify(web),
      ),
    );
    expect(out).toEqual({ ...web, places: { b: "新" } });
  });

  it("DATA_VERSION 꼴: yuramit-data make data-version과 같은 키 순서", () => {
    const manifest = {
      inputsSha: "i",
      files: Object.fromEntries(
        Object.keys(TARGETS).map((rel) => [
          `data/derived/${rel}`,
          { sha256: rel },
        ]),
      ),
    };
    const v = dataVersion({ tag: "places-v2026.12.02", commit: "c", manifest });
    expect(Object.keys(v)).toEqual(["tag", "commit", "inputsSha", "files"]);
    expect(Object.keys(v.files)).toEqual(Object.keys(TARGETS).sort());
    expect(v.files["web/planner/places.json"]).toEqual({
      target: "src/features/planner/data/places.json",
      sha256: "web/planner/places.json",
    });
  });
});

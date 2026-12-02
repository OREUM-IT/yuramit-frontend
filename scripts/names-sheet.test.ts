import { describe, expect, it } from "vitest";
import {
  currentSheet,
  dataFixCommands,
  diffSheet,
  splitSheetEdits,
  toCsv,
} from "./names-sheet.mjs";
import { parseCsv } from "./lib/csv.mjs";

describe("다국어 지명 검토 시트(scripts/names-sheet.mjs)", () => {
  const sheet = currentSheet();

  it("도시와 장소가 모두 들어 있고, 장소마다 5개 언어 이름이 있다", () => {
    expect(sheet.filter((r) => r.kind === "city").length).toBeGreaterThan(100);
    for (const r of sheet.filter((x) => x.kind === "place"))
      for (const l of ["ko", "en", "zh", "ja", "es"] as const)
        expect(r[l], `${r.id} ${l}`).not.toBe("");
  });

  it("내보낸 시트를 그대로 받으면 바뀐 칸이 없다(CSV 따옴표 · 쉼표 포함)", () => {
    const back = parseCsv(toCsv(sheet));
    expect(diffSheet(sheet, back)).toEqual({ cities: [], places: [] });
  });

  it("바뀐 칸만 찾고, 공식 명칭이 있는 중 · 일 이름은 표시한다", () => {
    const now = [
      {
        kind: "city",
        id: "가",
        ko: "가",
        en: "Ga",
        zh: "加",
        ja: "ガ",
        es: "Ga",
      },
      {
        kind: "place",
        id: "p1",
        ko: "절",
        en: "Jeol",
        zh: "寺",
        ja: "寺",
        es: "Templo",
        zh_src: "공식",
        ja_src: "앱",
      },
    ];
    const edited = [
      { ...now[0], zh: "伽" },
      { ...now[1], zh: "佛寺", ja: "お寺", es: "" },
    ];
    expect(diffSheet(now, edited)).toEqual({
      cities: [{ ko: "가", field: "zh", from: "加", to: "伽" }],
      places: [
        { id: "p1", field: "zh", from: "寺", to: "佛寺", official: true },
        { id: "p1", field: "ja", from: "寺", to: "お寺", official: false },
      ],
    });
  });

  it("받기는 둘로 나눈다: 웹 이름(도시 중 · 일 · 스페인어, 앱 번역)과 yuramit-data 정본 이름(장소 한 · 영, 도시 영어, 공식 명칭)", () => {
    const s = splitSheetEdits({
      cities: [
        { ko: "가", field: "zh", from: "加", to: "伽" },
        { ko: "가", field: "en", from: "Ga", to: "Gah" },
      ],
      places: [
        { id: "p1", field: "ko", from: "절", to: "큰절", official: false },
        {
          id: "p1",
          field: "en",
          from: "Jeol",
          to: "Keunjeol",
          official: false,
        },
        { id: "p1", field: "zh", from: "寺", to: "佛寺", official: true },
        { id: "p1", field: "ja", from: "寺", to: "お寺", official: false },
        {
          id: "p2",
          field: "es",
          from: "Templo",
          to: "Templo B",
          official: false,
        },
      ],
    });
    expect(s.cityNames.map((x) => x.field)).toEqual(["zh"]);
    expect(s.cityEn.map((x) => x.to)).toEqual(["Gah"]);
    expect(s.dataFixes).toEqual([
      { id: "p1", set: { ko: "큰절", en: "Keunjeol" } },
    ]);
    expect(s.officialNames.map((x) => x.field)).toEqual(["zh"]);
    expect(s.appNames.map((x) => `${x.id} ${x.field}`)).toEqual([
      "p1 ja",
      "p2 es",
    ]);
    expect(
      dataFixCommands([{ id: "p1", set: { en: "Jeol's Gate" } }], "a.csv"),
    ).toEqual([
      "python -m pipeline.place_tools.fix --id 'p1' --field name --set '{\"en\":\"Jeol'\\''s Gate\"}' " +
        "--source '웹 다국어 지명 검토 시트' --evidence '이름 고침 — 다국어 지명 검토 시트(a.csv)'",
    ]);
  });
});

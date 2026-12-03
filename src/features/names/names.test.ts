import { describe, expect, it } from "vitest";
import { cityName, CITY_INFO, regionName, REGIONS } from "../planner/regions";
import { placeName } from "../theme/place-meta";
import es from "./data/es.json";
import ja from "./data/ja.json";
import zh from "./data/zh.json";
import addedPlaces from "../planner/data/added-places.json";
import plannerPlaces from "../planner/data/places.json";
import appEs from "../translations/data/place-names.es.json";
import appJa from "../translations/data/place-names.ja.json";
import appZh from "../translations/data/place-names.zh.json";
import details from "../planner/data/place-details.json";
import { loadAppPlaceNames, loadNameTable } from "./server";

describe("언어별 이름표 (features/names)", () => {
  const place = { id: "gj1", ko: "효우당", en: "Hyowoodang" };

  it("중 · 일은 공식 명칭, 없으면 영어 → 한국어로 떨어진다", () => {
    expect(placeName(place, "zh", zh)).toBe(zh.places.gj1);
    expect(placeName(place, "ja", ja)).toBe(ja.places.gj1);
    expect(placeName({ ...place, id: "없는-id" }, "zh", zh)).toBe("Hyowoodang");
    expect(placeName({ id: "x", ko: "효우당", en: "" }, "ja", ja)).toBe(
      "효우당",
    );
    expect(placeName(place, "es", es)).toBe("Hyowoodang");
    expect(placeName(place, "ko", zh)).toBe("효우당");
  });

  it("권역 · 도시는 PoC 표기(REG · CITY_NAME), 없으면 영어", () => {
    const capital = REGIONS.find((r) => r.key === "capital")!;
    expect(regionName(capital, "zh", zh)).toBe("首都圈");
    expect(regionName(capital, "es", es)).toBe("Área Metropolitana de Seúl");
    expect(cityName("서울", "ja", ja)).toBe("ソウル");
    const noZh = Object.keys(CITY_INFO).find((c) => !(c in zh.cities));
    if (noZh) expect(cityName(noZh, "zh", zh)).toBe(CITY_INFO[noZh].en || noZh);
  });

  it("권역 7개가 세 언어 모두 있다", () => {
    for (const table of [zh, ja, es])
      expect(Object.keys(table.regions).sort()).toEqual(
        REGIONS.map((r) => r.key).sort(),
      );
  });

  it("한국어 · 영어 화면은 이름표를 싣지 않는다", async () => {
    for (const locale of ["ko", "en"]) {
      const table = await loadNameTable(locale);
      expect(Object.keys(table.places)).toHaveLength(0);
      expect(Object.keys(table.cities)).toHaveLength(0);
    }
    // 중국어 화면: 공식 명칭 + 앱이 옮긴 이름 = 모든 플래너 장소
    expect(Object.keys((await loadNameTable("zh")).places).length).toBe(
      Object.keys(zh.places).length + Object.keys(appZh).length,
    );
  });
});

describe("앱이 옮긴 장소 이름 (translations/data/place-names.<언어>.json)", () => {
  // 플래너 장소 = 원천 장소(places.json) + 손으로 붙인 장소(added-places.json)
  const ids = [...plannerPlaces, ...addedPlaces].map((p) => p.id);
  const tables = [
    [
      "zh",
      appZh as Record<string, string>,
      zh.places as Record<string, string>,
    ],
    [
      "ja",
      appJa as Record<string, string>,
      ja.places as Record<string, string>,
    ],
    [
      "es",
      appEs as Record<string, string>,
      es.places as Record<string, string>,
    ],
  ] as const;

  it.each(tables)("%s: 한글 없음 · 빈 값 없음 · 모르는 id 없음", (_, app) => {
    const known = new Set(ids);
    for (const [id, name] of Object.entries(app)) {
      expect(known.has(id), id).toBe(true);
      expect(name.trim(), id).toBe(name);
      expect(name.length, id).toBeGreaterThan(0);
      expect(/[ㄱ-ㆎ가-힣]/.test(name), `${id} ${name}`).toBe(false);
    }
  });

  it.each(tables)(
    "%s: 공식 명칭이 없는 장소만 채우고, 둘을 합치면 모든 플래너 장소에 이름이 있다",
    (_, app, official) => {
      for (const id of Object.keys(app))
        expect(Object.hasOwn(official, id), id).toBe(false);
      const missing = ids.filter(
        (id) => !Object.hasOwn(app, id) && !Object.hasOwn(official, id),
      );
      expect(missing).toEqual([]);
    },
  );

  it("이름표는 공식 명칭 → 앱이 옮긴 이름 순으로 합친다", async () => {
    const table = await loadNameTable("zh");
    const officialId = Object.keys(zh.places)[0];
    const appId = Object.keys(appZh)[0];
    expect(table.places[officialId]).toBe(
      (zh.places as Record<string, string>)[officialId],
    );
    expect(table.places[appId]).toBe((appZh as Record<string, string>)[appId]);
    expect(await loadAppPlaceNames("en")).toEqual({});
    expect(await loadNameTable("en")).toEqual(await loadNameTable("ko"));
  });
});

describe("상위 시설 이름이 붙었던 공식 중 · 일 이름 (장소 정본 8 · 9단계, 사용자 결정 2026-12-03)", () => {
  // 7곳의 공식 중 · 일 이름이 그 장소가 아니라 상위 시설(전시장 · 관광지 · 리조트 단지 · 해변) 이름이었다.
  // yuramit-data가 정본에서 그 공식 이름을 비웠고(places/fixes.csv field=name, fix 1657~1663),
  // Android 앱이 지은 이름은 이 리포의 앱 번역 층(place-names.zh · ja.json)에 둔다. 화면은 이름표(loadNameTable · placeName)로 앱 이름을 보인다
  const cases = [
    ["zh", "rs525", "Gloucester酒店 KINTEX", "韩国国际展览中心(KINTEX)"],
    ["zh", "rs186", "风之丘酒店&度假村", "风之丘"],
    ["zh", "rs46", "海云（High1）度假村 山丘公寓", "海云（High1）度假村"],
    ["zh", "rs138", "海云（High1）度假村 山谷公寓", "海云（High1）度假村"],
    ["zh", "rs508", "尚州银沙滩汽车露营场", "尚州银沙滩海边"],
    ["zh", "rs215", "麟蹄Speedium酒店", "麟蹄Speedium"],
    ["zh", "rs548", "SONO Belle济州 新馆", "SONO Belle济州"],
    ["ja", "rs186", "風の丘ホテル&リゾート", "風の丘"],
    ["ja", "rs46", "ハイワンリゾート ヒルコンドー", "ハイワンリゾート"],
    ["ja", "rs138", "ハイワンリゾート バレーコンドー", "ハイワンリゾート"],
    ["ja", "rs508", "尚州銀砂ビーチ オートキャンプ場", "尚州銀砂ビーチ"],
    ["ja", "rs215", "麟蹄スピーディウムホテル", "麟蹄スピーディウム"],
    ["ja", "rs548", "SONO Belle済州 新館", "SONO Belle済州"],
  ] as const;
  const official = {
    zh: zh.places as Record<string, string>,
    ja: ja.places as Record<string, string>,
  };
  const app = {
    zh: appZh as Record<string, string>,
    ja: appJa as Record<string, string>,
  };
  const byId = new Map(
    [...plannerPlaces, ...addedPlaces].map((p) => [p.id, p] as const),
  );
  const DETAILS = details as Record<string, { zh?: string; ja?: string }>;

  it("7곳 · 13개(중 7 · 일 6)", () => {
    expect(new Set(cases.map(([, id]) => id)).size).toBe(7);
    expect(cases.filter(([lang]) => lang === "zh")).toHaveLength(7);
    expect(cases.filter(([lang]) => lang === "ja")).toHaveLength(6);
  });

  it.each(cases)(
    "%s %s: 화면 이름은 앱 이름이고 상위 시설 이름이 아니다",
    async (lang, id, appName, parent) => {
      const place = byId.get(id);
      expect(place, id).toBeDefined();
      const table = await loadNameTable(lang);
      expect(table.places[id]).toBe(appName);
      expect(placeName(place!, lang, table)).toBe(appName);
      expect(placeName(place!, lang, table)).not.toBe(parent);
      // 받은 정본(공식 이름표 · 장소 상세)에는 그 공식 이름이 없고, 앱 번역 층에 있다
      expect(Object.hasOwn(official[lang], id), id).toBe(false);
      expect(DETAILS[id]?.[lang], id).toBeUndefined();
      expect(app[lang][id]).toBe(appName);
    },
  );

  it("rs525의 공식 일문 이름은 원래 없었고 앱 이름 그대로다(중문만 비웠다)", async () => {
    expect(Object.hasOwn(official.ja, "rs525")).toBe(false);
    expect((await loadNameTable("ja")).places.rs525).toBe(app.ja.rs525);
  });
});

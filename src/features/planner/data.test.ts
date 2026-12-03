import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import themePlaces from "../course/data/places.json";
import addedPlaces from "./data/added-places.json";
import placeDetails from "./data/place-details.json";
import placeLedger from "./data/place-ledger.json";
import signguCodes from "./data/signgu.json";
import type { PlannerPlaceDetail } from "./place-detail";
import {
  canonicalPlaceId,
  CITY_GROUPS,
  findPlace,
  isPlannerPlace,
  PLACE_ALIASES,
  PLACE_COUNT_BY_CITY,
  placesInScope,
  PLANNER_PLACES,
} from "./data";
import { BADGE_KEYS, hasBadge } from "./badges";
import { parseCourse, withKnownPlaces } from "./course-store";
import {
  canonicalSavedPlaces,
  isPlaceSaved,
  PLANNER_SOURCE,
  type SavedPlace,
} from "../../lib/local-store";
import { PLACE_TOMBSTONES } from "./place-tombstones";
import { sortPlaces } from "./list-order";
import {
  CITY_HUBS,
  CITY_INFO,
  PLACE_COUNT_BY_CITY as REGION_PLACE_COUNTS,
  PLANNER_ORIGINS,
  REGION_KEYS,
  REGIONS,
} from "./regions";

// 숫자는 PoC(Tour-Navigator-App main f44eb97) Tour Planner.dc.html을 목업 규칙대로 계산한 값이다
// (지도 권역 묶음 = MACRO_OF, 도시 고르기 묶음 = cityGroups). 목업(2026-09-27 12:57 내보내기) 화면 숫자와 같다.
// 도시별 장소 수만 목업과 다르다: 전용 화면 도시(서울 · 부산 · 제주 · 영월 · 경주 · 거제)의 전국 목록 장소도 그 도시에 넣는다
// (대표 결정 2026-09-28, scripts/build-planner.mjs). 목업 cityRows는 그 447곳을 전국 보기에만 넣었다.
// Android 앱 고침 흡수(장소 정본 이관 8 · 9단계, yuramit-data places/aliases.csv · allow/pickcity.csv) 뒤로는 목업과 더 다르다:
//   - 앱 병합 28쌍 중 빌드 장소 11곳을 합쳐 뺐다(수도권 2 · 충청권 3 · 경북권 1 · 경남권 2 · 전라권 3)
//   - 서울대공원 · 서울랜드(nax704 · nax705)는 주소가 과천시라 도시 고르기 도시가 과천이다(지역 locKo는 서울 그대로). 그래서 수도권 도시가 하나 늘었다

// 권역별 도시 수: REG 도시 + MACRO_OF에만 있는 도시(_mcExtra) + 수기 도시(scripts/data/manual-regions.json: 수도권 백령도 · 연평도)
const findRegionOf = (city: string) =>
  REGIONS.find((r) => r.cities.includes(city))?.key;

const REGION_CITY_COUNT = {
  capital: 33 + 2,
  gangwon: 18,
  chungcheong: 28,
  daegyeong: 24,
  dongnam: 20,
  honam: 37,
  jeju: 2,
};

// 추가 장소(added-places.json, 예전 인기 관광지 모으기 · 수기 표로 누적, 지금은 yuramit-data에서 받는다)는 빌드 장소 뒤에 붙는다.
// 빌드 장소 3,109곳에서 같은 장소 통합(웹 merge-same-places, 지금은 yuramit-data 별칭)으로 77곳을 뺀 3,032곳,
// 문을 닫은 충주 라이트월드(nax40, build-planner.mjs CLOSED_IDS, 2026-10-04)를 뺀 3,031곳
// (이름 혼용 전수 점검으로 14곳을 더 합쳤다: 김녕성세기해변 → 김녕해수욕장, 인사동 문화의거리 → 인사동 …),
// Android 앱 병합(장소 정본 8단계)으로 11곳을 더 합친 3,020곳
const BASE = 3020;
const ADDED = addedPlaces.length;
const TOTAL = BASE + ADDED;
/** 추가 장소 수(도시 · 권역별). 아래 기대값은 빌드 장소 수 + 이 값 */
const addedIn = (city: string) =>
  addedPlaces.filter((p) => p.pickCity === city).length;
const addedMacro = (key: string) =>
  addedPlaces.filter((p) => p.macro === key).length;
/** 추가 장소로만 생긴 도시(빌드 장소가 없던 김포 · 부천 · 광명) */
const BASE_CITIES = new Set(
  PLANNER_PLACES.slice(0, BASE).map((p) => p.pickCity),
);
const addedCityList = [
  ...new Set(
    addedPlaces.map((p) => p.pickCity).filter((c) => !BASE_CITIES.has(c)),
  ),
];
const addedCities = addedCityList.length;
const addedCitiesIn = (key: string) =>
  addedCityList.filter(
    (c) => addedPlaces.find((p) => p.pickCity === c)?.macro === key,
  ).length;

/**
 * 도시 고르기 도시(pickCity)가 지역(locKo)과 다른 장소. yuramit-data places/allow/pickcity.csv(정본 허용목록)와 같다.
 * 주소가 과천시라 도시 고르기는 과천, 지역은 웹 값 서울을 그대로 둔다(Android 고침, 장소 정본 8단계)
 */
const PICKCITY_ALLOW: ReadonlyMap<string, string> = new Map([
  ["nax704", "과천"], // 서울대공원
  ["nax705", "과천"], // 서울랜드
  ["ctmcf709ca2", "과천"], // 국립과천과학관
  ["ctmdeefdf21", "과천"], // 국립현대미술관 과천
]);

describe("플래너 데이터", () => {
  it("장소는 3,020곳(원천 3,118곳에서 맥도날드 9곳 · 같은 장소 88곳 · 폐장 1곳 제외) + 추가 장소 1,807곳 = 4,827곳이고 id가 겹치지 않는다", () => {
    expect([BASE + ADDED, ADDED]).toEqual([4827, 1807]);
    expect(PLANNER_PLACES).toHaveLength(TOTAL);
    expect(new Set(PLANNER_PLACES.map((p) => p.id)).size).toBe(TOTAL);
  });

  it("추가 장소는 pop<contentid> · odii<tid> · ctm<해시> id · 도시 고르기 도시 · 시군구 코드가 있고 빌드 장소와 이름 · 위치가 겹치지 않는다", () => {
    const base = PLANNER_PLACES.slice(0, BASE);
    for (const p of PLANNER_PLACES.slice(BASE)) {
      expect(p.id, p.id).toMatch(/^(pop\d{1,12}|odii\d+|ctm[0-9a-f]{8})$/);
      expect(p.pickCity, p.id).toBe(PICKCITY_ALLOW.get(p.id) ?? p.locKo);
      expect(REGION_KEYS).toContain(p.macro);
      expect(base.some((q) => q.locKo === p.locKo && q.ko === p.ko)).toBe(
        false,
      );
    }
  });

  it("도시 고르기 장소 수: 전용 화면 도시는 전용 화면 장소 + 같은 도시의 전국 목록 장소", () => {
    expect(
      Object.fromEntries(
        ["서울", "부산", "제주", "영월", "경주", "거제"].map((c) => [
          c,
          PLACE_COUNT_BY_CITY.get(c),
        ]),
      ),
    ).toEqual({
      서울: 250 + addedIn("서울"), // 252에서 서울대공원 · 서울랜드가 과천으로
      부산: 175 + addedIn("부산"),
      제주: 170 + addedIn("제주"),
      영월: 28 + addedIn("영월"),
      경주: 68 + addedIn("경주"),
      거제: 45 + addedIn("거제"),
    });
  });

  it("도시 고르기 장소 수 + 전국에만 속한 장소 = 전체, 도시 보기는 그 도시 장소만", () => {
    const sum = [...PLACE_COUNT_BY_CITY.values()].reduce((a, b) => a + b, 0);
    const nationOnly = PLANNER_PLACES.filter((p) => !p.pickCity).length;
    expect(PLACE_COUNT_BY_CITY.size).toBe(125 + addedCities); // 124 + 과천
    expect(sum).toBe(BASE + ADDED);
    expect(nationOnly).toBe(0);
    expect(sum + nationOnly).toBe(TOTAL);
    for (const [city, n] of PLACE_COUNT_BY_CITY) {
      const list = placesInScope({ kind: "city", city });
      expect(list, city).toHaveLength(n);
      for (const p of list)
        expect(PICKCITY_ALLOW.get(p.id) ?? p.locKo, p.id).toBe(city);
    }
    expect(placesInScope({ kind: "nation", region: null })).toHaveLength(TOTAL);
  });

  it("권역 묶음 이름과 장소 수가 목업 지도와 같다", () => {
    expect(REGIONS.map((r) => r.ko)).toEqual([
      "수도권",
      "강원권",
      "충청권",
      "경북권",
      "경남권",
      "전라권",
      "제주권",
    ]);
    const byRegion = Object.fromEntries(
      REGION_KEYS.map((k) => [
        k,
        placesInScope({ kind: "nation", region: k }).length,
      ]),
    );
    // 목업 669 · 360 · 430 · 358 · 621 · 423 · 170에서 앱 병합으로 뺀 빌드 장소 11곳(수도권 2 · 충청권 3 · 경북권 1 · 경남권 2 · 전라권 3)
    expect(byRegion).toEqual({
      capital: 667 + addedMacro("capital"),
      gangwon: 360 + addedMacro("gangwon"),
      chungcheong: 427 + addedMacro("chungcheong"),
      daegyeong: 357 + addedMacro("daegyeong"),
      dongnam: 619 + addedMacro("dongnam"),
      honam: 420 + addedMacro("honam"),
      jeju: 170 + addedMacro("jeju"),
    });
  });

  it("도시 고르기 묶음별 도시 수는 목업과 같고, 장소 수는 권역 장소 수와 같다(같은 장소는 합쳐서 하나)", () => {
    expect(
      Object.fromEntries(
        CITY_GROUPS.map((g) => [
          g.key,
          [
            g.cities.length,
            g.cities.reduce((s, c) => s + PLACE_COUNT_BY_CITY.get(c)!, 0),
          ],
        ]),
      ),
    ).toEqual({
      // 수도권 도시는 목업 21 + 과천(서울대공원 · 서울랜드)
      capital: [22 + addedCitiesIn("capital"), 667 + addedMacro("capital")],
      gangwon: [18 + addedCitiesIn("gangwon"), 360 + addedMacro("gangwon")],
      chungcheong: [
        19 + addedCitiesIn("chungcheong"),
        427 + addedMacro("chungcheong"),
      ],
      daegyeong: [
        16 + addedCitiesIn("daegyeong"),
        357 + addedMacro("daegyeong"),
      ],
      dongnam: [19 + addedCitiesIn("dongnam"), 619 + addedMacro("dongnam")],
      honam: [30 + addedCitiesIn("honam"), 420 + addedMacro("honam")],
      jeju: [1 + addedCitiesIn("jeju"), 170 + addedMacro("jeju")],
    });
  });

  it("도시 고르기 묶음: 권역 대표 도시가 먼저, 나머지는 장소 수 많은 순, 모든 도시가 한 번씩", () => {
    const pins = ["서울", "강릉", "대전", "대구", "부산", "전주", "제주"];
    for (const g of CITY_GROUPS) {
      if (g.key === "etc") continue;
      const pin = pins.find((c) => g.cities.includes(c));
      if (pin) expect(g.cities[0], g.key).toBe(pin);
      const rest = g.cities.filter((c) => c !== pin);
      const counts = rest.map((c) => PLACE_COUNT_BY_CITY.get(c)!);
      expect(counts, g.key).toEqual([...counts].sort((a, b) => b - a));
    }
    const all = CITY_GROUPS.flatMap((g) => g.cities);
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBe(PLACE_COUNT_BY_CITY.size);
  });

  it("출발지는 출발지.csv 61곳 + 수기 2곳(인천항 연안여객터미널 백령 · 연평 항로)이고 수단에 전철(metro)이 들어 있다", () => {
    expect(Object.keys(PLANNER_ORIGINS)).toHaveLength(61 + 2);
    expect(PLANNER_ORIGINS.incheonPortBaengnyeong.route).toBe("baengnyeong");
    expect(PLANNER_ORIGINS.incheonPortYeonpyeong.route).toBe("yeonpyeong");
    expect(PLANNER_ORIGINS.seoul.modes).toEqual(["ktx", "metro"]);
  });

  it("모든 장소에 도시와 권역이 있고, 도시는 그 권역의 목록에 있다", () => {
    const regionOf = new Map(
      REGIONS.flatMap((r) => r.cities.map((c) => [c, r.key] as const)),
    );
    const missing = PLANNER_PLACES.filter(
      (p) => !p.locKo || !p.macro || regionOf.get(p.locKo) !== p.macro,
    );
    expect(missing).toEqual([]);
  });

  // 데이터랩 인기 · 관광특구 · 관광단지는 yuramit-data(develop ac9eb34) popRank · zone 기준
  // 100선 · 열린관광지는 공식 명단 표(yuramit-data places/lists/k100.csv · open-tourism.csv) 기준:
  // 100선 100건이 묶은 장소 153곳(5대 고궁 5곳 · 한강공원 10곳 …), 열린관광지 2015~2026 211건이 가리키는 장소 203곳
  // 유네스코는 세계유산 17건 구성요소 표(yuramit-data places/lists/unesco.csv) 기준 95곳(2025 반구천의 암각화 포함, 2026-10-04)
  it("배지 필터 장소 수: 데이터랩 인기 173 · 유네스코 95 · 100선 153 · 열린관광지 203 · 관광특구 · 관광단지 203", () => {
    expect(
      Object.fromEntries(
        BADGE_KEYS.map((b) => [
          b,
          PLANNER_PLACES.filter((p) => hasBadge(p, b)).length,
        ]),
      ),
    ).toEqual({ pop: 173, un: 95, k100: 153, bf: 203, zone: 203 });
  });

  it("좌표는 한국 안(위도 33~39 · 경도 124~132)이다", () => {
    const outside = PLANNER_PLACES.filter(
      (p) => p.lat < 33 || p.lat > 39 || p.lng < 124 || p.lng > 132,
    );
    expect(outside).toEqual([]);
  });

  it("권역은 7개이고 권역별 도시 수가 REG + MACRO_OF와 같다", () => {
    expect(REGIONS.map((r) => r.key)).toEqual([...REGION_KEYS]);
    expect(
      Object.fromEntries(REGIONS.map((r) => [r.key, r.cities.length])),
    ).toEqual(REGION_CITY_COUNT);
  });

  it("장소가 있는 도시는 가운데 좌표가 있고, 관문은 PoC REGION_HUB에 없는 14곳과 김포 말고 모두 있다", () => {
    const cities = new Set(PLANNER_PLACES.map((p) => p.locKo));
    for (const city of cities) {
      expect(CITY_INFO[city]?.lat, city).toBeTypeOf("number");
      expect(CITY_INFO[city]?.lng, city).toBeTypeOf("number");
    }
    expect([...cities].filter((c) => !CITY_HUBS[c]).sort()).toEqual(
      [
        "화성",
        "연천",
        "평택",
        "의정부",
        "안산",
        "영광",
        "홍천",
        "경산",
        "청도",
        "진도",
        "양구",
        "화천",
        "나주",
        "안성",
        "김포", // 수기 장소로 생긴 도시(2026-10-03). 부천 · 광명은 부천역 · 광명역을 관문으로 적었다
        // 국보 소재지로 생긴 김제 · 구례 · 강진 · 영천 · 의성 · 영양 · 영암 · 예천 · 청양 · 김천(2026-10-04)은 역 · 터미널을 관문으로 적었다
        // 보물 소재지로 생긴 고흥 · 괴산 · 구리 · 금산 · 무안 · 성남 · 성주 · 안양 · 영동 · 옥천 · 음성 · 의령 · 의왕 · 진천 · 칠곡 · 하남 · 함평(2026-10-04)도 같다
        // 시장 추가로 생긴 오산(2026-10-04)도 오산역을 관문으로 적었다
        // 리조트 · 호텔 추가로 생긴 증평(블랙스톤 벨포레, 2026-10-04)은 증평역을 관문으로 적었다
        // 오래된 한식당 100선으로 생긴 동두천(송월관, 2026-10-04)은 동두천중앙역을 관문으로 적었다
      ].sort(),
    );
    // 수기 관문(백령도 · 연평도, scripts/data/manual-regions.json)은 장소가 들기 전에도 있다
    expect(Object.keys(CITY_HUBS).filter((c) => cities.has(c))).toHaveLength(
      cities.size - 15,
    );
    for (const c of ["백령도", "연평도"]) {
      expect(CITY_HUBS[c]?.modes, c).toEqual(["ship"]);
      expect(CITY_INFO[c]?.lat, c).toBeTypeOf("number");
      expect(findRegionOf(c), c).toBe("capital");
    }
  });

  it("체류 · 운영시간 필드가 일정 모듈이 읽는 꼴이다", () => {
    for (const p of PLANNER_PLACES) {
      expect(Number.isFinite(p.min), p.id).toBe(true);
      if (p.open !== null && p.close !== null)
        expect(p.close, p.id).toBeGreaterThan(p.open);
    }
  });
});

describe("도시별 장소 수(regions.json placeCounts)", () => {
  it("places.json의 pickCity를 센 값과 같다(빌드 스크립트가 적은 값이 데이터와 어긋나지 않는다)", () => {
    const m = new Map<string, number>();
    for (const p of PLANNER_PLACES)
      if (p.pickCity) m.set(p.pickCity, (m.get(p.pickCity) ?? 0) + 1);
    expect(Object.fromEntries(REGION_PLACE_COUNTS)).toEqual(
      Object.fromEntries(m),
    );
    expect(REGION_PLACE_COUNTS).toBe(PLACE_COUNT_BY_CITY);
  });
});

describe("도시 고르기 도시(pickCity): 전용 화면 도시의 전국 목록 장소도 그 도시에", () => {
  // 전용 화면 묶음과 전국 목록에 함께 있던 같은 장소는 하나로 합쳐 뺐다(같은 장소 통합, 2026-10-03). [남긴 id, 뺀 id]
  // 뺀 id는 place-aliases.json으로 남긴 장소에 이어진다. 전용 화면 쪽을 남기고 전국 목록 쪽의 인기 순위를 옮겼다(서울스카이 · 올레시장 · 사려니숲길)
  const SAME: readonly [string, string][] = [
    ["bc10", "ctt7"], // 부산 BIFF 광장 = BIFF광장
    ["ywx1", "ro106"], // 고씨굴 = 영월 고씨굴
    ["gjx29", "ro166"], // 감은사지 = 경주 감은사지동서삼층석탑
    ["bcx42", "ro177"], // 동백섬 · 누리마루 = 동백섬
    ["yw2", "ro188"], // 영월 장릉 = 장릉
    ["bcx28", "ro226"], // 달맞이길 문탠로드 = 해운대달맞이길
    ["kd5", "ro666"], // 롯데월드타워 서울스카이 = 서울스카이(인기 78위)
    ["jdx29", "ro15"], // 제주 올레시장 = 서귀포매일올레시장(인기 3위)
    ["jdx5", "ro261"], // 사려니숲길 = 한라산둘레길 사려니숲길(인기 15위)
    ["bcx31", "ro762"], // 부산 F1963 = F1963
    ["gjx19", "rs60"], // 힐튼 경주 = 힐튼호텔 경주
    ["kdx26", "nax701"], // 서울숲 = 서울숲
    ["gjx8", "nax773"], // 경주 양남 주상절리 = 양남 주상절리 파도소리길
    ["yw1", "nax893"], // 청령포 = 청령포 관음송
  ];
  // 이름 규칙에 걸리지만 다른 장소라 둘 다 도시에 남긴다(안에 든 시설 · 행사, 인사동 근처 호텔)
  const DIFFERENT: readonly [string, string][] = [
    ["ro17", "kdx9"], // 코엑스 · 코엑스 별마당도서관
    ["ro19", "kdx12"], // 반포한강공원 · 반포한강공원 달빛무지개분수
    ["ro118", "gjx26"], // 경주중앙시장 · 중앙시장 야시장
    ["rs175", "kdx5"], // 오라카이 인사동 스위츠(숙박) · 인사동
  ];
  const SCREEN_CITIES = ["서울", "부산", "제주", "영월", "경주", "거제"];
  const byId = new Map(PLANNER_PLACES.map((p) => [p.id, p]));

  it("도시 장소 수 = 그 도시(locKo) 장소 수 − 허용목록으로 다른 도시에 고르는 장소(같은 장소는 합쳐서 하나)", () => {
    for (const city of SCREEN_CITIES) {
      const inCity = PLANNER_PLACES.filter(
        (p) => p.locKo === city && !PICKCITY_ALLOW.has(p.id),
      );
      expect(PLACE_COUNT_BY_CITY.get(city), city).toBe(inCity.length);
    }
  });

  it("모든 장소에 pickCity가 있고 locKo와 같다. 다른 것은 정본 허용목록(places/allow/pickcity.csv) 4곳뿐이다", () => {
    for (const p of PLANNER_PLACES)
      expect(p.pickCity, p.id).toBe(PICKCITY_ALLOW.get(p.id) ?? p.locKo);
    expect(
      PLANNER_PLACES.filter((p) => p.pickCity !== p.locKo)
        .map((p) => p.id)
        .sort(),
    ).toEqual([...PICKCITY_ALLOW.keys()].sort());
  });

  it("같은 장소 쌍은 남긴 쪽만 데이터에 있고, 뺀 id는 남긴 장소로 이어진다", () => {
    for (const [keep, drop] of SAME) {
      expect(byId.has(keep), keep).toBe(true);
      expect(byId.has(drop), drop).toBe(false);
      expect(PLACE_ALIASES[drop], drop).toBe(keep);
      expect(findPlace(drop)?.id, drop).toBe(keep);
      expect(isPlannerPlace(drop), drop).toBe(true);
    }
    const seoul = placesInScope({ kind: "city", city: "서울" });
    expect(seoul.filter((p) => p.ko === "서울숲").map((p) => p.id)).toEqual([
      "kdx26",
    ]);
    expect(byId.get("kd5")?.popRank).toBe(78);
    expect(byId.get("jdx29")?.popRank).toBe(3);
    expect(byId.get("jdx5")?.popRank).toBe(15);
  });

  it("신규 관광지 id(kto:<contentid>)는 같은 contentid의 추가 장소(pop<contentid>)가 있으면 그 장소로 이어진다", () => {
    const pop = PLANNER_PLACES.find((p) => /^pop\d+$/.test(p.id));
    if (pop) {
      const kto = `kto:${pop.id.slice(3)}`;
      expect(canonicalPlaceId(kto)).toBe(pop.id);
      expect(findPlace(kto)?.id).toBe(pop.id);
      expect(isPlannerPlace(kto)).toBe(true);
    }
    expect(canonicalPlaceId("kto:999999999999")).toBe("kto:999999999999");
    expect(isPlannerPlace("kto:999999999999")).toBe(false);
  });

  it("다른 장소 쌍은 둘 다 도시 목록에 있다", () => {
    for (const pair of DIFFERENT)
      for (const id of pair) expect(byId.get(id)?.pickCity, id).toBeTruthy();
  });

  it("데이터랩 인기 순위가 있는 173곳은 모두 도시 목록에 있다(중복을 빼며 순위를 잃지 않는다)", () => {
    const ranked = PLANNER_PLACES.filter((p) => p.popRank !== undefined);
    expect(ranked).toHaveLength(173);
    expect(ranked.every((p) => p.pickCity === p.locKo)).toBe(true);
  });

  it("전에는 전국 보기에만 있던 경주 장소(분황사 · 경주중앙시장)가 경주 목록에 있다", () => {
    const names = placesInScope({ kind: "city", city: "경주" }).map(
      (p) => p.ko,
    );
    expect(names).toEqual(expect.arrayContaining(["분황사", "경주중앙시장"]));
  });

  it("경주 목록은 데이터랩 인기 순서대로(경주중앙시장 19위가 분황사 50위보다 앞)", () => {
    const list = sortPlaces(placesInScope({ kind: "city", city: "경주" }), {
      nation: false,
      name: (p) => p.ko,
      city: (p) => p.locKo,
    });
    const ranked = list.filter((p) => p.popRank !== undefined);
    expect(list.slice(0, ranked.length)).toEqual(ranked);
    const ranks = ranked.map((p) => p.popRank!);
    expect(ranks).toEqual([...ranks].sort((x, y) => x - y));
    const at = (ko: string) => list.findIndex((p) => p.ko === ko);
    expect(list[at("경주중앙시장")].popRank).toBe(19);
    expect(list[at("분황사")].popRank).toBe(50);
    expect(at("경주중앙시장")).toBeLessThan(at("분황사"));
  });
});

// 받은 장소 파일 지킴: 11단계(정리)에서 지운 장소 스크립트 시험 중 받은 파일만 읽던 검사를 옮겼다(옛 시험 이름은 각 it 위 주석).
// 같은 검사가 yuramit-data 시험에 없어서, 그쪽에 생길 때까지 웹이 받을 때(pull-places → npm run check) 잡는다(docs/structure.md).
// 명단 표(100선 · 열린관광지 · 유네스코)는 이 리포에 없어 「배지는 명단의 장소에만」은 그대로 옮기지 못하고 대리 검사로 본다
const DETAILS = placeDetails as Record<string, PlannerPlaceDetail>;
const SIGNGU = signguCodes as Record<string, string>;

describe("받은 장소 파일 지킴(11단계에서 지운 스크립트 시험을 옮김)", () => {
  const activeIds = new Set(PLANNER_PLACES.map((p) => p.id));
  const byId = new Map(PLANNER_PLACES.map((p) => [p.id, p]));

  // 옛 clean-place-sources.test 「장소 데이터의 좌표 기준에 작업 기록이 남지 않았다」.
  // yuramit-data make place-add는 수기 표에 좌표 근거(coord)가 없으면 src.ko에 「좌표 수기 입력(지도 검증 필요, 날짜)」를 적고,
  // 장소 시트는 한국어 화면에서 src.ko를 그대로 보인다(외국어 화면은 옮기지 못한 조각을 조용히 뺀다). 받기 전에 yuramit-data에서 고친다
  it("좌표 기준(place-details.json src.ko)에 작업 기록(날짜 · 사용자 요청 · 검증 · 확인 필요 · 좌표 수기 입력 · 노선 표기)이 없다", () => {
    const left = Object.entries(DETAILS).filter(([, d]) =>
      /\d{4}-\d{2}-\d{2}|사용자 요청|검증 필요|확인 필요|좌표 수기 입력|노선 표기/.test(
        d.src?.ko ?? "",
      ),
    );
    expect(left.map(([id]) => id)).toEqual([]);
  });

  // 옛 merge-same-places.test. yuramit-data는 150m 안의 합칠 후보를 보고만 하고 실패하지 않는다
  it("같은 도시에 정규화한 이름이 같은 장소가 없다(숙소 빼고. 앞의 도시 이름도 뗀다: 「부여 무량사」 = 「무량사」)", () => {
    const norm = (s: string, city: string) => {
      let k = s
        .replace(/\(.*?\)|\[.*?\]/g, "")
        .replace(/[\s·\-_.,'"]/g, "")
        .toLowerCase();
      if (k.startsWith(city) && k.length > city.length + 1)
        k = k.slice(city.length);
      return k;
    };
    const seen = new Map<string, string>();
    const same: string[] = [];
    for (const p of PLANNER_PLACES) {
      if (p.cat === "stay") continue;
      const key = `${p.locKo}|${norm(p.ko, p.locKo)}`;
      const other = seen.get(key);
      if (other) same.push(`${p.id} ${p.ko} = ${other}`);
      else seen.set(key, p.id);
    }
    expect(same).toEqual([]);
  });

  // 옛 merge-same-places.test 「합친 id는 상세 · 시군구 표에 없고, 남긴 장소는 둘 다 있다」.
  // 시군구 표의 키가 장소 id와 같은지는 lib/tour-api.test.ts가 본다
  it("합친 id · 뺀 id는 상세 · 시군구 표에 없고, 남긴 장소는 둘 다 있으며, 상세 표의 키는 장소 id와 같다", () => {
    for (const [drop, keep] of Object.entries(PLACE_ALIASES)) {
      expect(drop in DETAILS, drop).toBe(false);
      expect(drop in SIGNGU, drop).toBe(false);
      expect(activeIds.has(keep), keep).toBe(true);
      expect(keep in DETAILS, keep).toBe(true);
      expect(keep in SIGNGU, keep).toBe(true);
    }
    for (const id of Object.keys(PLACE_TOMBSTONES)) {
      expect(id in DETAILS, id).toBe(false);
      expect(id in SIGNGU, id).toBe(false);
    }
    expect(Object.keys(DETAILS).sort()).toEqual([...activeIds].sort());
  });

  // 옛 apply-badge-lists.test 「배지는 표의 장소에만 있다」(플래너 · 테마 코스)의 대리 검사.
  // 명단 표가 없어 k100 · un · bf가 명단과 같은지는 여기서 못 본다(배지 수 153 · 95 · 203은 위 「배지 필터 장소 수」가 본다).
  // 명단 ⇔ 배지 검사는 yuramit-data 시험에 더해야 한다(docs/structure.md)
  it("100선 배지(k100)는 상세에 100선 선정 정보가 있는 장소에만 있고, 선정 정보는 99건(100건 중 제주올레길은 장소 없음)으로 건마다 장소 수가 맞다", () => {
    const flagged = PLANNER_PLACES.filter((p) => p.k100).map((p) => p.id);
    const withInfo = Object.keys(DETAILS).filter((id) => DETAILS[id].k100);
    expect(flagged.sort()).toEqual(withInfo.sort());
    const byEntry = new Map<string, number[]>();
    for (const id of withInfo) {
      const k = DETAILS[id].k100!;
      expect(k.edition, id).toBe("2025~2026");
      byEntry.set(k.entry, [...(byEntry.get(k.entry) ?? []), k.places]);
    }
    expect(byEntry.size).toBe(99);
    for (const [entry, counts] of byEntry)
      expect(counts, entry).toEqual(counts.map(() => counts.length));
  });

  it("테마 코스 장소의 k100 · un · bf는 같은 장소(합친 테마 층 소유 행은 남긴 장소)의 플래너 배지와 같다", () => {
    for (const list of Object.values(themePlaces))
      for (const p of list) {
        const q = byId.get(canonicalPlaceId(p.id));
        expect(q, p.id).toBeDefined();
        expect([p.k100, p.un, p.bf], p.id).toEqual([q!.k100, q!.un, q!.bf]);
      }
  });

  // 옛 apply-place-notes.test 「표의 문장이 데이터 설명에 들어가 있다」. 문장 표는 yuramit-data places/lists/notes.csv이고
  // 여기서는 그 표가 문장을 붙인 11곳의 한국어 설명에 그 명단 이름이 남았는지만 본다(문장 전체 · 새 행은 보지 않는다)
  it("명단 문장(한식당 100선 · 식객 · 빵지도)을 붙인 11곳의 한국어 설명에 그 명단 이름이 있다", () => {
    const LIST_NAME = {
      한식당100선: "「한국인이 사랑하는 오래된 한식당 100선」",
      식객: "『식객』",
      빵지도: "「전국 빵지도」",
    } as const;
    const NOTED: readonly [string, keyof typeof LIST_NAME][] = [
      ["ctmfd1d62c9", "한식당100선"],
      ["ro115", "한식당100선"],
      ["ro233", "한식당100선"],
      ["ro262", "식객"],
      ["ctm8ae05855", "식객"],
      ["ctmda2ea78c", "빵지도"],
      ["ro771", "빵지도"],
      ["na6", "빵지도"],
      ["ro264", "빵지도"],
      ["nax286", "빵지도"],
      ["ro163", "빵지도"],
    ];
    for (const [id, list] of NOTED)
      expect(DETAILS[canonicalPlaceId(id)]?.desc?.ko, id).toContain(
        LIST_NAME[list],
      );
  });
});

// id 원장(data/place-ledger.json, yuramit-data places/master.csv에서 받는다): develop · main에 한 번이라도 들어간 장소 id를 모두 적는다.
// 웹 전체 이력(2026-09-25 첫 커밋 ~ 2026-12-02 77d85d3)으로 시작했다: 4,987개 = 장소 4,855 + 합친 90 + 아주 뺀 42.
// Android 앱 병합 28쌍을 흡수한 뒤(장소 정본 8단계): 4,987개 = 장소 4,827 + 합친 118 + 아주 뺀 42.
// id는 바꾸지 않고, 원장은 줄지 않는다. 장소를 빼면 별명(place-aliases.json)이나 묘비(place-tombstones.json)가 남아야 한다
type LedgerRow = {
  id: string;
  status: "active" | "merged" | "removed";
  aliasOf: string;
  firstSeen: string;
  reason: string;
};
const LEDGER = placeLedger as readonly LedgerRow[];
/** 시작 원장(앞 4,987행)의 id를 줄바꿈으로 이은 sha256. 앞 행을 지우거나 id를 바꾸면 달라진다 */
const SEED = {
  count: 4987,
  sha256: "ff1ddd40dfadfa60ad0881110c35032c0c8c710e08adcc50ff8ef6fc1443dea5",
};
/** 장소 id 꼴(PoC 접두어 · 수기 ctm<해시> · 인기 관광지 pop<contentid> · 오디 odii<tid>) */
const PLACE_ID =
  /^(?:(?:ro|nax|rs|ctt|ctu|na|kdx?|jdx?|bcx?|gjx?|gzx?|ywx?)\d+[a-c]?|ctm[0-9a-f]{8}|pop\d+|odii\d+)$/;

type Base = {
  /** 테스트 이름에 보이는 기준(어디서 구한 어느 커밋인지) */
  label: string;
  /** 비교할 커밋 */
  commit: string;
  /** 갈림점을 못 구해 기준 브랜치 끝과 비교하면 true. 이 브랜치에 아직 없는 기준 브랜치의 새 장소가 빠진 것으로 보일 수 있다 */
  tipOnly: boolean;
};

/**
 * 비교할 기준 커밋.
 *  - PLACE_LEDGER_BASE가 있으면 그 커밋 그대로. CI는 PR 머지 커밋의 첫 부모(머지 커밋을 만들 때의 기준 브랜치 끝)를 받아 넘긴다(.github/workflows/ci.yml)
 *  - 아니면 기준 브랜치(PR이면 origin/<GITHUB_BASE_REF>, 아니면 origin/develop)와 HEAD의 갈림점(git merge-base).
 *    기준 브랜치가 앞서 나가도(git fetch 뒤 develop에 새 장소) 이 브랜치가 잃은 id만 잡는다
 *  - 갈림점을 못 구하면(얕은 체크아웃) 기준 브랜치 끝(tipOnly)
 * 어느 것도 없으면(git 없음 · 기준 브랜치를 받지 않음) null
 */
function findBase(): Base | null {
  const git = (args: string[]) =>
    execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  const verify = (ref: string) => {
    try {
      return git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
    } catch {
      return null;
    }
  };
  const given = process.env.PLACE_LEDGER_BASE;
  const givenCommit = given ? verify(given) : null;
  if (givenCommit)
    return {
      label: `PLACE_LEDGER_BASE ${givenCommit.slice(0, 7)}`,
      commit: givenCommit,
      tipOnly: false,
    };
  const refs = [
    process.env.GITHUB_BASE_REF && `origin/${process.env.GITHUB_BASE_REF}`,
    "origin/develop",
  ].filter((r): r is string => !!r);
  for (const ref of refs) {
    const tip = verify(ref);
    if (!tip) continue;
    try {
      const commit = git(["merge-base", "HEAD", tip]);
      return {
        label: `${ref} 갈림점 ${commit.slice(0, 7)}`,
        commit,
        tipOnly: false,
      };
    } catch {
      return {
        label: `${ref} 끝 ${tip.slice(0, 7)}`,
        commit: tip,
        tipOnly: true,
      };
    }
  }
  return null;
}

/** 기준 ref의 플래너 데이터 JSON. 그 ref에 파일이 없으면 null */
function baseJson<T>(ref: string, file: string): T | null {
  try {
    return JSON.parse(
      execFileSync(
        "git",
        ["show", `${ref}:src/features/planner/data/${file}`],
        {
          encoding: "utf8",
          maxBuffer: 1 << 28,
          stdio: ["ignore", "pipe", "ignore"],
        },
      ),
    ) as T;
  } catch {
    return null;
  }
}

describe("장소 id 원장(place-ledger.json)", () => {
  const ledgerIds = LEDGER.map((r) => r.id);
  const activeIds = new Set(PLANNER_PLACES.map((p) => p.id));
  const aliasIds = new Set(Object.keys(PLACE_ALIASES));
  const tombIds = new Set(Object.keys(PLACE_TOMBSTONES));

  it("행 꼴: id가 겹치지 않고, 상태 · 처음 들어간 날 · 별명 · 까닭이 맞는 꼴이다", () => {
    expect(new Set(ledgerIds).size).toBe(LEDGER.length);
    for (const r of LEDGER) {
      expect(r.id, r.id).toMatch(PLACE_ID);
      expect(["active", "merged", "removed"], r.id).toContain(r.status);
      expect(r.firstSeen, r.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(r.aliasOf !== "", r.id).toBe(r.status === "merged");
      expect(r.reason !== "", r.id).toBe(r.status !== "active");
    }
  });

  it("시작 원장 4,987개(웹 전체 이력)는 지우거나 바꾸지 않고, 새 id는 끝에 붙는다", () => {
    expect(LEDGER.length).toBeGreaterThanOrEqual(SEED.count);
    const seed = ledgerIds.slice(0, SEED.count);
    expect(createHash("sha256").update(seed.join("\n")).digest("hex")).toBe(
      SEED.sha256,
    );
  });

  it("원장 id는 장소 · 별명 · 묘비 중 정확히 한 곳에만 있고, 그 자리가 원장 상태와 같다", () => {
    const where = (id: string) =>
      [
        activeIds.has(id) && "active",
        aliasIds.has(id) && "merged",
        tombIds.has(id) && "removed",
      ].filter(Boolean);
    const wrong = LEDGER.filter(
      (r) => where(r.id).length !== 1 || where(r.id)[0] !== r.status,
    ).map(
      (r) =>
        `${r.id}: 원장 ${r.status}, 데이터 ${where(r.id).join("+") || "없음"}`,
    );
    expect(wrong).toEqual([]);
    // 거꾸로 장소 · 별명 · 묘비의 id는 모두 원장에 있다(새 장소는 yuramit-data가 원장 끝에 붙인다)
    const known = new Set(ledgerIds);
    const unknown = [...activeIds, ...aliasIds, ...tombIds].filter(
      (id) => !known.has(id),
    );
    expect(unknown).toEqual([]);
    const count = (st: LedgerRow["status"]) =>
      LEDGER.filter((r) => r.status === st).length;
    expect([count("active"), count("merged"), count("removed")]).toEqual([
      activeIds.size,
      aliasIds.size,
      tombIds.size,
    ]);
  });

  it("합친 id는 원장의 aliasOf와 같은 장소(active)로 이어지고, 별명은 한 번에 닿는다(연쇄 없음)", () => {
    for (const r of LEDGER.filter((x) => x.status === "merged")) {
      expect(PLACE_ALIASES[r.id], r.id).toBe(r.aliasOf);
      expect(activeIds.has(r.aliasOf), r.id).toBe(true);
    }
  });

  it("묘비에는 이름 · 까닭 · 뺀 날 · 커밋이 있고, 원장 까닭과 같다", () => {
    const reason = new Map(LEDGER.map((r) => [r.id, r.reason]));
    for (const [id, t] of Object.entries(PLACE_TOMBSTONES)) {
      expect(t.ko, id).not.toBe("");
      expect(t.reason, id).toBe(reason.get(id));
      expect(t.removedAt, id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(t.removedIn, id).toMatch(/^[0-9a-f]{7,40}$/);
    }
  });

  it("?place= 딥링크 · 북마크의 옛 id: 합친 id는 남긴 장소로 풀리고, 뺀 id는 장소가 아니다", () => {
    for (const r of LEDGER) {
      if (r.status === "merged") {
        expect(canonicalPlaceId(r.id), r.id).toBe(r.aliasOf);
        expect(findPlace(r.id)?.id, r.id).toBe(r.aliasOf);
        expect(isPlannerPlace(r.id), r.id).toBe(true);
      } else if (r.status === "removed") {
        expect(canonicalPlaceId(r.id), r.id).toBe(r.id);
        expect(findPlace(r.id), r.id).toBeUndefined();
        expect(isPlannerPlace(r.id), r.id).toBe(false);
      } else {
        expect(findPlace(r.id)?.id, r.id).toBe(r.id);
      }
    }
  });

  it("저장된 코스 · 플랜은 뺀 id를 조용히 빼고, 합친 id는 남긴 장소로 바꾼다(같은 장소는 하나)", () => {
    const merged = LEDGER.filter((r) => r.status === "merged");
    const removed = LEDGER.filter((r) => r.status === "removed");
    const kept = [...new Set(merged.map((r) => r.aliasOf))];
    const course = withKnownPlaces(
      parseCourse(
        JSON.stringify({
          city: "서울",
          placeIds: [...removed, ...merged].map((r) => r.id),
        }),
      ),
      isPlannerPlace,
      canonicalPlaceId,
    );
    expect(course.placeIds).toEqual(kept);
    expect(
      withKnownPlaces(
        parseCourse(
          JSON.stringify({ city: "서울", placeIds: removed.map((r) => r.id) }),
        ),
        isPlannerPlace,
        canonicalPlaceId,
      ),
    ).toMatchObject({ placeIds: [], city: null });
  });

  it("플래너에서 저장한 장소(북마크)의 합친 id는 남긴 장소로 풀려 「저장됨」이 되고(같은 장소는 하나), 뺀 id는 지금처럼 남는다", () => {
    const merged = LEDGER.filter((r) => r.status === "merged");
    const removed = LEDGER.filter((r) => r.status === "removed");
    const saved: SavedPlace[] = [...merged, ...removed].map((r, i) => ({
      id: r.id,
      source: PLANNER_SOURCE,
      savedAt: i,
      name: { ko: r.id, en: r.id },
    }));
    const list = canonicalSavedPlaces(saved, {
      source: PLANNER_SOURCE,
      id: canonicalPlaceId,
    });
    expect(list.map((p) => p.id)).toEqual([
      ...new Set(merged.map((r) => r.aliasOf)),
      ...removed.map((r) => r.id),
    ]);
    for (const r of merged)
      expect(isPlaceSaved(list, r.aliasOf, PLANNER_SOURCE), r.id).toBe(true);
  });

  it("테마 코스 장소 id(스탬프 · 저장 키)는 모두 원장에 있고, 합친 4곳(kdx10 · kdx47 · jdx50 · bcx30)은 테마 층이 그대로 가진다", () => {
    const status = new Map(LEDGER.map((r) => [r.id, r]));
    const ids = Object.values(themePlaces).flatMap((list) =>
      list.map((p) => p.id),
    );
    expect(ids.filter((id) => !status.has(id))).toEqual([]);
    const merged = ids.filter((id) => status.get(id)?.status !== "active");
    expect(merged.sort()).toEqual(["bcx30", "jdx50", "kdx10", "kdx47"]);
    for (const id of merged)
      expect(activeIds.has(status.get(id)!.aliasOf), id).toBe(true);
  });

  const base = findBase();
  it.skipIf(!base)(
    `기준(${base?.label ?? "없음"})에 있던 장소 id는 별명 · 묘비 없이 빠지지 않고, 원장 행은 그대로 앞에 남는다`,
    () => {
      const ref = base!.commit;
      const hint = base!.tipOnly
        ? `기준 브랜치 끝(${base!.label})과 비교했다(갈림점을 못 구함). 기준 브랜치를 먼저 합치거나 이력을 더 받는다(git fetch --deepen)`
        : undefined;
      const idsOf = (file: string) =>
        (baseJson<{ id: string }[]>(ref, file) ?? []).map((p) => p.id);
      const baseLedger = baseJson<LedgerRow[]>(ref, "place-ledger.json") ?? [];
      const baseIds = new Set([
        ...idsOf("places.json"),
        ...idsOf("added-places.json"),
        ...Object.keys(
          baseJson<Record<string, string>>(ref, "place-aliases.json") ?? {},
        ),
        ...Object.keys(
          baseJson<Record<string, unknown>>(ref, "place-tombstones.json") ?? {},
        ),
        ...baseLedger.map((r) => r.id),
      ]);
      expect(baseIds.size).toBeGreaterThan(0);
      const known = new Set(ledgerIds);
      const lost = [...baseIds].filter(
        (id) =>
          !known.has(id) ||
          !(activeIds.has(id) || aliasIds.has(id) || tombIds.has(id)),
      );
      expect(lost, hint).toEqual([]);
      expect(ledgerIds.slice(0, baseLedger.length), hint).toEqual(
        baseLedger.map((r) => r.id),
      );
    },
  );
});

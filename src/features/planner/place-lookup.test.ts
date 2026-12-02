import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import placeLedger from "./data/place-ledger.json";
import { canonicalPlaceId, placesInScope, type Scope } from "./data";
import { initialSelection } from "./place-lookup";

// 지도 탭을 ?place=<id>로 열 때 처음 고를 장소(place-lookup.ts initialSelection)와, 지도 탭(PlannerMapTab.tsx)이 그것을 실제로 쓰는지.
// 지도 탭은 카카오 지도 · 라우터 · 번역을 써서 테스트에서 그리지 않는다. 그래서 고르는 규칙은 순수 함수로 시험하고,
// 컴포넌트는 그 함수로 첫 선택을 정하는지(되돌리면 실패하는지)를 소스에서 본다
type LedgerRow = { id: string; status: string; aliasOf: string };
const LEDGER = placeLedger as readonly LedgerRow[];

const idsIn = (scope: Scope) => new Set(placesInScope(scope).map((p) => p.id));
const NATION = idsIn({ kind: "nation", region: null });
const SEOUL = idsIn({ kind: "city", city: "서울" });
const BUSAN = idsIn({ kind: "city", city: "부산" });

describe("?place= 첫 선택(initialSelection)", () => {
  it("합친 옛 id는 남긴 장소를 고른다(nax701 → kdx26 서울숲)", () => {
    expect(initialSelection("nax701", NATION)).toBe("kdx26");
    expect(initialSelection("nax701", SEOUL)).toBe("kdx26");
  });

  it("원장의 합친 id 118개(웹 90 + Android 앱 병합 28)는 모두 남긴 장소를, 아주 뺀 id 42개는 아무것도 고르지 않는다(시트를 열지 않는다)", () => {
    const merged = LEDGER.filter((r) => r.status === "merged");
    const removed = LEDGER.filter((r) => r.status === "removed");
    expect([merged.length, removed.length]).toEqual([118, 42]);
    for (const r of merged)
      expect(initialSelection(r.id, NATION), r.id).toBe(r.aliasOf);
    for (const r of removed)
      expect(initialSelection(r.id, NATION), r.id).toBeNull();
    expect(initialSelection("nax40", NATION)).toBeNull();
  });

  it("지금 장소는 그대로, 범위 밖 · 모르는 id · 빈 값은 고르지 않는다", () => {
    expect(initialSelection("kdx26", SEOUL)).toBe("kdx26");
    expect(initialSelection("kdx26", BUSAN)).toBeNull();
    expect(initialSelection("nax701", BUSAN)).toBeNull();
    expect(initialSelection("ro999999", NATION)).toBeNull();
    expect(initialSelection(undefined, NATION)).toBeNull();
    expect(initialSelection("", NATION)).toBeNull();
  });

  it("신규 관광지 kto:는 범위 밖이라도 고른다(기억해 두기 전이면 지도 탭이 받아 기억한다)", () => {
    // 장소 데이터에 pop<contentid>로 들어오지 않을 콘텐츠 id(들어온 곳은 canonicalPlaceId가 그 장소로 푼다)
    const kto = "kto:999999999999";
    expect(canonicalPlaceId(kto)).toBe(kto);
    expect(initialSelection(kto, new Set())).toBe(kto);
    expect(initialSelection(kto, BUSAN)).toBe(kto);
    expect(initialSelection("kto:abc", NATION)).toBeNull();
  });
});

describe("지도 탭(PlannerMapTab.tsx)의 옛 id 처리", () => {
  const src = readFileSync(resolve(__dirname, "PlannerMapTab.tsx"), "utf8");

  it("첫 선택을 initialSelection(initialPlace, scopeIds)로 정한다", () => {
    expect(src).toMatch(
      /useState<string \| null>\(\s*\(\)\s*=>\s*initialSelection\(\s*initialPlace,\s*scopeIds,?\s*\),?\s*\)/,
    );
  });

  it("장소 시트의 저장 버튼에 canonicalPlaceId를 넘긴다(옛 id로 저장한 북마크도 「저장됨」)", () => {
    expect(src).toMatch(
      /<SavePlaceButton\b[^>]*\bsource=\{PLANNER_SOURCE\}[^>]*\bcanonical=\{canonicalPlaceId\}/,
    );
  });
});

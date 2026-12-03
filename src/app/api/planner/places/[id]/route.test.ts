import { describe, expect, it } from "vitest";
import details from "@/features/planner/data/place-details.json";
import placeLedger from "@/features/planner/data/place-ledger.json";
import { PLACE_TOMBSTONES } from "@/features/planner/place-tombstones";
import { GET } from "./route";

// 장소 상세 API는 id 원장(features/planner/data/place-ledger.json)에 있는 id에 404를 주지 않는다:
// 지금 장소(active)와 합쳐서 뺀 옛 id(merged → 남긴 장소의 상세)는 200, 아주 뺀 장소(removed, 묘비)는 410과 사유
type LedgerRow = { id: string; status: string; aliasOf: string };
const LEDGER = placeLedger as readonly LedgerRow[];
const DETAILS = details as Readonly<Record<string, unknown>>;

function get(id: string, locale?: string) {
  const url = new URL(
    `http://localhost/api/planner/places/${encodeURIComponent(id)}`,
  );
  if (locale) url.searchParams.set("locale", locale);
  return GET(new Request(url), { params: Promise.resolve({ id }) });
}

describe("GET /api/planner/places/[id]", () => {
  it("원장의 모든 id: active · merged는 200(merged는 남긴 장소의 상세), removed는 410", async () => {
    const wrong: string[] = [];
    for (const r of LEDGER) {
      const res = await get(r.id);
      const want = r.status === "removed" ? 410 : 200;
      if (res.status !== want) {
        wrong.push(`${r.id}(${r.status}): ${res.status}`);
        continue;
      }
      const body = await res.json();
      if (r.status === "removed") {
        const t = PLACE_TOMBSTONES[r.id];
        if (body.reason !== t.reason || body.removedAt !== t.removedAt)
          wrong.push(`${r.id}: 묘비 사유가 다르다`);
      } else {
        const key = r.status === "merged" ? r.aliasOf : r.id;
        if (JSON.stringify(body) !== JSON.stringify(DETAILS[key]))
          wrong.push(`${r.id}: ${key}의 상세가 아니다`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("합친 옛 id에 ?locale=을 붙이면 남긴 장소와 같은 표시 값(view)을 준다", async () => {
    const merged = LEDGER.filter((r) => r.status === "merged").slice(0, 5);
    expect(merged.length).toBeGreaterThan(0);
    for (const r of merged)
      for (const locale of ["ko", "en", "ja"]) {
        const [a, b] = await Promise.all([
          get(r.id, locale),
          get(r.aliasOf, locale),
        ]);
        expect(a.status, r.id).toBe(200);
        expect(await a.json(), `${r.id} ${locale}`).toEqual(await b.json());
      }
  });

  it("원장에 없는 id는 지금처럼 404", async () => {
    const res = await get("ro999999");
    expect(res.status).toBe(404);
  });

  it("상위 시설 이름이던 공식 중 · 일 이름을 비운 7곳은 그 언어에서 「앱이 번역했어요」다(사용자 결정 2026-12-03)", async () => {
    const cleared = {
      zh: ["rs525", "rs186", "rs46", "rs138", "rs508", "rs215", "rs548"],
      ja: ["rs186", "rs46", "rs138", "rs508", "rs215", "rs548"],
    };
    for (const [locale, ids] of Object.entries(cleared))
      for (const id of ids) {
        const body = await (await get(id, locale)).json();
        expect(body[locale], `${id} ${locale}`).toBeUndefined();
        expect(body.view.appTranslated, `${id} ${locale}`).toBe(true);
      }
  });
});

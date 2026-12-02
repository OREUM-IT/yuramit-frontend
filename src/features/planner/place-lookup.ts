import {
  canonicalPlaceId,
  findPlace,
  isPlannerPlace,
  type PlannerPlace,
} from "./data";
import { extraPlace } from "./extra-places";
import { isKtoId } from "./kto-place";

// 앱 장소(places.json)와 브라우저가 기억해 둔 신규 관광지(extra-places.ts)를 함께 찾는다. 코스 탭 · 코스 담기 · 지도 탭이 쓴다

/** 앱 장소 또는 기억해 둔 신규 관광지 */
export function findAnyPlace(id: string): PlannerPlace | undefined {
  return findPlace(id) ?? extraPlace(id);
}

/** 코스에 남길 수 있는 id인지(앱 장소 · 기억해 둔 신규 관광지). 담은 코스에서 모르는 장소를 거를 때 쓴다 */
export function isKnownPlace(id: string): boolean {
  return isPlannerPlace(id) || extraPlace(id) !== undefined;
}

/** 코스에 남길 id. 합쳐서 뺀 옛 id는 남긴 장소 id로 바꾼다(place-aliases.json), 신규 관광지 id는 그대로 */
export function canonicalKnownId(id: string): string {
  return canonicalPlaceId(id);
}

/**
 * 지도 탭을 ?place=<id>로 열 때 처음 고를 장소 id(PlannerMapTab). 고를 수 없으면 null(시트를 열지 않는다).
 *  - 합쳐서 뺀 옛 id(place-aliases.json)는 남긴 장소로 푼다(ME 「저장한 장소」 · 공유 주소의 옛 id)
 *  - 신규 관광지 kto:는 범위 밖이라도 고른다(기억해 두기 전이면 지도 탭이 서버에서 받아 기억한 뒤 시트가 열린다)
 *  - 아주 뺀 장소(묘비 place-tombstones.json) · 모르는 id · 지금 범위(scopeIds) 밖 장소는 고르지 않는다
 */
export function initialSelection(
  initialPlace: string | undefined,
  scopeIds: ReadonlySet<string>,
): string | null {
  if (!initialPlace) return null;
  const id = canonicalPlaceId(initialPlace);
  return isKtoId(id) || scopeIds.has(id) ? id : null;
}

import tombstones from "./data/place-tombstones.json";

// 장소 데이터에서 아주 뺀 장소(묘비). 같은 곳으로 합칠 장소가 없어 뺀 id만 둔다(합친 id는 data/place-aliases.json).
// id 원장(data/place-ledger.json)의 status=removed 행과 같다(data.test.ts가 맞춘다. 규칙은 yuramit-data docs/pipeline.md 「장소 정본 다루기」).
//   - 저장된 코스 · 플랜은 이 id를 지금처럼 조용히 뺀다(장소 데이터에 없는 id, course-store.ts withKnownPlaces)
//   - 장소 상세 API(app/api/planner/places/[id])는 404가 아니라 410과 사유를 준다
// 클라이언트 번들에 넣지 않으려고 data.ts와 나눴다. Route Handler와 테스트만 import한다
export type PlaceTombstone = {
  /** 마지막으로 배포된 한국어 이름 */
  ko: string;
  /** 뺀 까닭 */
  reason: string;
  /** 뺀 날(YYYY-MM-DD, 한국 시각) */
  removedAt: string;
  /** 뺀 커밋(develop) */
  removedIn: string;
};

export const PLACE_TOMBSTONES: Readonly<Record<string, PlaceTombstone>> =
  tombstones;

/** 아주 뺀 장소면 그 묘비, 아니면 undefined */
export function findTombstone(id: string): PlaceTombstone | undefined {
  return Object.hasOwn(PLACE_TOMBSTONES, id) ? PLACE_TOMBSTONES[id] : undefined;
}

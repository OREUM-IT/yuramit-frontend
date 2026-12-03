// 장소 정본 이관(2026-12, 6단계)으로 멈춘 스크립트가 부른다. 장소 행(목록 · 좌표 · 이름 · 배지 · 별칭 · 묘비 · 원장)은
// yuramit-data(OREUM-IT/yuramit-data)가 정본이고, 이 리포는 scripts/pull-places.mjs로 받기만 한다.
// 멈춘 스크립트의 내보낸 함수는 테스트가 쓰므로 그대로 두고, 실행만 막는다. 11단계(정리)에서 스크립트째 지운다.

/** 안내를 찍고 종료 코드 1로 멈춘다. how: yuramit-data에서 같은 일을 하는 명령 */
export function movedToYuramitData(script, how) {
  console.error(
    [
      `${script}: 멈췄습니다. 장소 데이터는 yuramit-data가 정본입니다(장소 정본 이관, 2026-12).`,
      `  yuramit-data에서: ${how}`,
      "  → make places → data PR 머지 뒤 이 리포에서 node scripts/pull-places.mjs --ref <태그|커밋> 으로 받습니다",
      "  (docs/structure.md 「장소 데이터는 yuramit-data에서 받는다」, yuramit-data docs/pipeline.md 「장소 정본 다루기」)",
    ].join("\n"),
  );
  process.exit(1);
}

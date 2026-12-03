// (멈춤) 인기 관광지에서 앱 장소 목록에 없는 곳을 모으던 개발 서버 전용 Route Handler(lib/tour-collect.ts).
// 장소 정본 이관(2026-12, 6단계)으로 장소를 더하는 일은 yuramit-data(`make place-add`)가 하고, 이 리포는
// scripts/pull-places.mjs로 받기만 한다. 그래서 개발 서버에서도 410을 준다(배포는 전처럼 404).
// 모으는 규칙은 lib/tour-collect.ts에 남아 있고 11단계(정리)에서 이 파일과 함께 지운다
export function GET() {
  if (process.env.NODE_ENV === "production")
    return Response.json({ message: "not found" }, { status: 404 });
  return Response.json(
    {
      message:
        "moved: places are added in yuramit-data (make place-add) and pulled with scripts/pull-places.mjs",
    },
    { status: 410 },
  );
}

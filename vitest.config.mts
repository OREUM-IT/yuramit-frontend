import { defineConfig } from "vitest/config";

// 테스트에서도 tsconfig의 "@/" 경로를 푼다. Route Handler를 그대로 불러 시험할 때 쓴다
// (src/app/api/planner/places/[id]/route.test.ts). 나머지는 vitest 기본값이다
export default defineConfig({ resolve: { tsconfigPaths: true } });

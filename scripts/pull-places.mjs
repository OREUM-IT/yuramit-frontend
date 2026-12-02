#!/usr/bin/env node
// 장소 데이터를 yuramit-data(장소 정본, OREUM-IT/yuramit-data)에서 받는다(장소 정본 이관 6단계).
// 이 리포는 장소 목록 · 좌표 · 이름 · 배지 · 별칭 · 묘비를 만들지 않는다. 고칠 것은 yuramit-data에서 고친다
// (`make place-add` · `make place-merge` · `make place-fix` → `make places`, yuramit-data docs/pipeline.md 「장소 정본 다루기」).
//
// 사용법:
//   node scripts/pull-places.mjs --ref <태그|커밋> [--data <yuramit-data 폴더>]   새 버전으로 받는다
//   node scripts/pull-places.mjs [--data <yuramit-data 폴더>]                     DATA_VERSION.json의 커밋을 다시 받는다(CI가 이것으로 git diff 0을 본다)
//   (yuramit-data 폴더: --data → 환경변수 YURAMIT_DATA_DIR → 이 리포 옆 ../yuramit-data. git 클론이어야 한다)
//
// 하는 일:
//   1. yuramit-data의 그 커밋에서(작업 트리가 아니라 `git show <커밋>:<경로>`로) data/derived/places.manifest.json과
//      투영 파일 data/derived/web/* 12개를 읽고, 파일마다 sha256이 manifest와 같은지 본다. 다르거나 빠지면 멈춘다.
//      manifest에 아래 TARGETS에 없는 web/ 파일이 있어도 멈춘다(받을 자리를 정하지 않은 새 파일)
//   2. 통째 파일 8개는 바이트 그대로 쓴다(.prettierignore에 넣어 포매터가 건드리지 않는다)
//   3. 섞인 파일 4개는 키 단위로 합친 뒤 prettier를 돌린다
//      - planner/data/regions.json: regions · cities · placeCounts는 정본, hubs · origins는 웹
//      - names/data/{zh,ja}.json: places만 정본(공식 이름), regions · cities는 웹
//      - course/data/places.json: 같은 id 행의 좌표 · 배지(lat · lng · k100 · un · bf)만 정본. 테마 목록과
//        테마 층 소유 행(합친 id kdx10 · kdx47 · jdx50 · bcx30)은 웹
//   4. scripts/apply-place-ledger.mjs로 웹 전용 id 키 층(시티투어 · 번역 · 이름표 · 테마 칸 · 이야기 · 인기 대조표)을 원장에 맞춘다
//   5. features/planner/data/DATA_VERSION.json에 {tag, commit, inputsSha, files{투영 경로: {target, sha256}}}를 쓴다
//      (yuramit-data `make data-version CONSUMER=web`과 같은 꼴. Android sync_web_assets.sh가 *.json이라 같이 복사한다)
//   그 뒤 npm run check. 받은 파일이 DATA_VERSION과 같은지는 scripts/pull-places.test.ts가 본다
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { applyPlaceLedger, formatFile } from "./apply-place-ledger.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DATA_VERSION_FILE = "src/features/planner/data/DATA_VERSION.json";
export const MANIFEST = "data/derived/places.manifest.json";
/** 정본 투영 파일(data/derived 기준) → 이 리포 자리. keys · merge가 없으면 통째 파일 */
export const TARGETS = {
  "web/course/places.fields.json": {
    target: "src/features/course/data/places.json",
    merge: "course",
  },
  "web/names/ja.places.json": {
    target: "src/features/names/data/ja.json",
    keys: ["places"],
  },
  "web/names/zh.places.json": {
    target: "src/features/names/data/zh.json",
    keys: ["places"],
  },
  "web/planner/added-places.json": {
    target: "src/features/planner/data/added-places.json",
  },
  "web/planner/place-aliases.json": {
    target: "src/features/planner/data/place-aliases.json",
  },
  "web/planner/place-details.json": {
    target: "src/features/planner/data/place-details.json",
  },
  "web/planner/place-ledger.json": {
    target: "src/features/planner/data/place-ledger.json",
  },
  "web/planner/place-tombstones.json": {
    target: "src/features/planner/data/place-tombstones.json",
  },
  "web/planner/places.json": {
    target: "src/features/planner/data/places.json",
  },
  "web/planner/regions.core.json": {
    target: "src/features/planner/data/regions.json",
    keys: ["regions", "cities", "placeCounts"],
  },
  "web/planner/signgu.json": {
    target: "src/features/planner/data/signgu.json",
  },
  "web/translations/place-names.en.json": {
    target: "src/features/translations/data/place-names.en.json",
  },
};
const COURSE_FIELDS = ["lat", "lng", "k100", "un", "bf"];

export const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

/** JSON.stringify(x, null, 2) + 개행 — yuramit-data js_json과 같은 바이트 */
const jsJson = (x) => JSON.stringify(x, null, 2) + "\n";

/** 테마 층 소유 행: 테마 목록에 있지만 원장에서 active가 아닌 id(설계 ⑩, yuramit-data places/lists/theme.csv owner=theme) */
export function themeOwnedIds(course, ledger) {
  const status = new Map(ledger.map((r) => [r.id, r.status]));
  const out = new Set();
  for (const list of Object.values(course))
    for (const p of list) if (status.get(p.id) !== "active") out.add(p.id);
  return out;
}

/** 테마 목록에서 정본 몫(id → 좌표 · 배지)을 뽑는다. yuramit-data project.web_course_fields와 같다 */
export function courseFields(course, themeOwned) {
  const out = {};
  for (const list of Object.values(course))
    for (const p of list)
      if (!themeOwned.has(p.id) && !(p.id in out))
        out[p.id] = Object.fromEntries(COURSE_FIELDS.map((k) => [k, p[k]]));
  return out;
}

/**
 * 이 리포 파일 텍스트에서 정본 투영 파일과 같은 바이트를 다시 만든다(받은 파일 확인용, pull의 거꾸로).
 * ledger: place-ledger.json 행(테마 층 소유 행을 가린다)
 */
export async function canonicalPart(rel, text, ledger) {
  const spec = TARGETS[rel];
  if (!spec) throw new Error(`모르는 투영 파일: ${rel}`);
  if (!spec.keys && !spec.merge) return text;
  const data = JSON.parse(text);
  if (spec.merge === "course")
    return jsJson(courseFields(data, themeOwnedIds(data, ledger)));
  if (spec.keys.length === 1) return jsJson(data[spec.keys[0]]);
  const core = Object.fromEntries(spec.keys.map((k) => [k, data[k]]));
  return formatFile(resolve(ROOT, spec.target), JSON.stringify(core, null, 2));
}

/** 섞인 파일: 이 리포 파일(webText)에 투영 파일(projected)을 합친 텍스트(prettier 전) */
export function mergeInto(rel, projected, webText) {
  const spec = TARGETS[rel];
  const web = JSON.parse(webText);
  const mine = JSON.parse(projected);
  if (spec.merge === "course") {
    const rows = new Set(Object.values(web).flatMap((l) => l.map((p) => p.id)));
    const missing = Object.keys(mine).filter((id) => !rows.has(id));
    if (missing.length)
      throw new Error(
        `${rel}: 테마 목록에 없는 id ${missing.join(", ")} — 테마 장소를 더하는 일은 웹 테마 층에서 먼저 한다`,
      );
    for (const list of Object.values(web))
      for (const p of list) if (mine[p.id]) Object.assign(p, mine[p.id]);
  } else if (spec.keys.length === 1) web[spec.keys[0]] = mine;
  else for (const k of spec.keys) web[k] = mine[k];
  return jsJson(web);
}

function git(dir, args, encoding = "utf8") {
  return execFileSync("git", ["-C", dir, ...args], {
    encoding,
    maxBuffer: 1 << 30,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/** yuramit-data 폴더: --data → YURAMIT_DATA_DIR → ../yuramit-data */
export function resolveDataDir(arg, root = ROOT) {
  const dir = resolve(
    arg || process.env.YURAMIT_DATA_DIR || resolve(root, "../yuramit-data"),
  );
  if (!existsSync(resolve(dir, ".git")))
    throw new Error(
      `yuramit-data 클론이 없습니다: ${dir}\n` +
        "--data <폴더>나 YURAMIT_DATA_DIR 환경변수로 yuramit-data git 클론 경로를 주세요",
    );
  return dir;
}

/** 커밋 · 태그를 풀고 그 커밋의 manifest · 투영 파일을 읽어 sha256을 확인한다 */
export function readRelease(dir, ref) {
  let commit;
  try {
    commit = git(dir, ["rev-parse", "--verify", `${ref}^{commit}`]).trim();
  } catch {
    throw new Error(
      `yuramit-data(${dir})에 ${ref}가 없습니다. git -C ${dir} fetch 로 받아 오세요`,
    );
  }
  let tag = null;
  try {
    git(dir, ["rev-parse", "--verify", "--quiet", `refs/tags/${ref}`]);
    tag = ref;
  } catch {
    // 태그가 아니라 커밋을 줬다
  }
  const show = (path) => git(dir, ["show", `${commit}:${path}`], "buffer");
  const manifest = JSON.parse(show(MANIFEST).toString("utf8"));
  const known = new Set(Object.keys(TARGETS).map((r) => `data/derived/${r}`));
  const unknown = Object.keys(manifest.files ?? {}).filter(
    (p) => p.startsWith("data/derived/web/") && !known.has(p),
  );
  if (unknown.length)
    throw new Error(
      `manifest에 받을 자리를 정하지 않은 웹 투영 파일이 있습니다: ${unknown.join(", ")} (scripts/pull-places.mjs TARGETS)`,
    );
  const files = {};
  for (const rel of Object.keys(TARGETS)) {
    const meta = manifest.files?.[`data/derived/${rel}`];
    if (!meta) throw new Error(`manifest에 data/derived/${rel}이 없습니다`);
    const bytes = show(`data/derived/${rel}`);
    const got = sha256(bytes);
    if (got !== meta.sha256)
      throw new Error(
        `data/derived/${rel} sha256이 manifest와 다릅니다: ${got} ≠ ${meta.sha256} (yuramit-data에서 make places를 다시 돌려야 한다)`,
      );
    files[rel] = bytes;
  }
  return { commit, tag, manifest, files };
}

/** DATA_VERSION.json 값. 키 순서 tag · commit · inputsSha · files(투영 경로 순) */
export function dataVersion({ tag, commit, manifest }) {
  /** @type {Record<string, { target: string, sha256: string }>} */
  const files = {};
  for (const rel of Object.keys(TARGETS).sort())
    files[rel] = {
      target: TARGETS[rel].target,
      sha256: manifest.files[`data/derived/${rel}`].sha256,
    };
  return { tag, commit, inputsSha: manifest.inputsSha, files };
}

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--ref" || a === "--data") out[a.slice(2)] = argv[++i];
    else throw new Error(`모르는 인자: ${a}`);
  }
  return out;
}

async function main() {
  const opt = args(process.argv.slice(2));
  const dvPath = resolve(ROOT, DATA_VERSION_FILE);
  const prev = existsSync(dvPath)
    ? JSON.parse(readFileSync(dvPath, "utf8"))
    : null;
  const ref = opt.ref ?? prev?.commit;
  if (!ref)
    throw new Error(
      "받을 커밋이 없습니다. --ref <태그|커밋>을 주세요(DATA_VERSION.json이 아직 없다)",
    );
  const dir = resolveDataDir(opt.data);
  const release = readRelease(dir, ref);
  if (!release.tag && prev?.commit === release.commit) release.tag = prev.tag;

  // 받기 전 상태(새로 합친 장소 · 새로 뺀 장소와 그 이름을 apply-place-ledger에 넘긴다)
  const read = (p) => JSON.parse(readFileSync(resolve(ROOT, p), "utf8"));
  const old = {
    aliases: read(TARGETS["web/planner/place-aliases.json"].target),
    places: [
      ...read(TARGETS["web/planner/places.json"].target),
      ...read(TARGETS["web/planner/added-places.json"].target),
    ],
    tombstones: Object.keys(
      read(TARGETS["web/planner/place-tombstones.json"].target),
    ),
  };

  const changed = [];
  for (const [rel, spec] of Object.entries(TARGETS)) {
    const file = resolve(ROOT, spec.target);
    const now = existsSync(file) ? readFileSync(file) : null;
    const bytes = release.files[rel];
    const next =
      spec.keys || spec.merge
        ? Buffer.from(
            await formatFile(
              file,
              mergeInto(rel, bytes.toString("utf8"), now.toString("utf8")),
            ),
            "utf8",
          )
        : bytes;
    if (now && Buffer.compare(now, next) === 0) continue;
    writeFileSync(file, next);
    changed.push(spec.target);
  }

  // 정본 places.json v2의 합친 · 뺀 행 이름(받기 전 웹에 없던 장소가 같은 릴리스에서 합쳐지거나 빠진 경우)
  const v2 = JSON.parse(
    git(dir, ["show", `${release.commit}:data/derived/places.json`]),
  );
  const droppedNames = Object.fromEntries(
    v2.places
      .filter((p) => p.status === "merged" || p.status === "removed")
      .map((p) => [p.id, { ko: p.nameKo, en: p.nameEn }]),
  );
  const ledger = await applyPlaceLedger({ old, droppedNames });

  const dv = dataVersion(release);
  const dvText = await formatFile(dvPath, JSON.stringify(dv, null, 2));
  if (!existsSync(dvPath) || readFileSync(dvPath, "utf8") !== dvText) {
    writeFileSync(dvPath, dvText, "utf8");
    changed.push(DATA_VERSION_FILE);
  }

  const c = release.manifest.counts ?? {};
  console.log(
    `yuramit-data ${release.tag ?? "(태그 없음)"} ${release.commit.slice(0, 12)} · inputsSha ${release.manifest.inputsSha.slice(0, 12)} · ` +
      `장소 ${c.active} · 합친 id ${c.merged} · 뺀 id ${c.removed} (원장 ${c.total})`,
  );
  for (const f of changed) console.log(`  받음 ${f}`);
  for (const f of ledger.changed)
    console.log(`  원장에 맞춤 ${relative(ROOT, f)}`);
  if (ledger.merged.length)
    console.log(`  새로 합친 id ${ledger.merged.join(" ")}`);
  if (ledger.removed.length)
    console.log(`  새로 뺀 id ${ledger.removed.join(" ")}`);
  console.log(
    changed.length + ledger.changed.length
      ? "바뀐 파일이 있다. npm run check 뒤 DATA_VERSION.json과 함께 커밋한다"
      : "바뀐 파일 없음",
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  await main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });

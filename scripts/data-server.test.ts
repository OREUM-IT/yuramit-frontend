import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  mergeDataServer,
  resolveDataServerDir,
  unescapeJs,
} from "./data-server.mjs";

const place = {
  id: "gj1",
  ko: "불국사",
  en: "Bulguksa Temple",
  cat: "heal",
  min: 90,
  macro: "daegyeong",
};

describe("data-server 합치기", () => {
  it("cat은 catFinal로, popRank · zone(vz)은 값이 있을 때만 뒤에 붙인다", () => {
    const { place: out, changed } = mergeDataServer(place, {
      catFinal: "herit",
      nameEn: "Bulguksa Temple",
      popRank: 3,
      zone: "경주시 관광단지 (2008 지정)",
    });
    expect(out).toEqual({
      ...place,
      cat: "herit",
      vz: "경주시 관광단지 (2008 지정)",
      popRank: 3,
    });
    expect(Object.keys(out).slice(-2)).toEqual(["vz", "popRank"]);
    expect(changed).toEqual({ cat: true, en: false });
    // 원래 객체는 그대로
    expect(place.cat).toBe("heal");
  });

  it("값이 없으면 넣지 않고, 원천에 있던 지정구역도 data-server 값을 따른다", () => {
    const { place: out, changed } = mergeDataServer(
      { ...place, vz: "옛 문구" },
      {
        catFinal: "heal",
        nameEn: "Bulguksa Temple",
        popRank: null,
        zone: null,
      },
    );
    expect(out).toEqual(place);
    expect(changed).toEqual({ cat: false, en: false });
  });

  it("영어 이름은 이스케이프를 풀고 다를 때만 바꾼다", () => {
    expect(unescapeJs("Yeonhee\\'s Supermarket")).toBe("Yeonhee's Supermarket");
    expect(unescapeJs("Land\\u2019s End Village")).toBe("Land’s End Village");
    const same = mergeDataServer(
      { ...place, en: "Children's Museum" },
      { catFinal: "heal", nameEn: "Children\\'s Museum" },
    );
    expect(same.changed.en).toBe(false);
    const fixed = mergeDataServer(place, {
      catFinal: "heal",
      nameEn: "Bulguksa",
    });
    expect(fixed.place.en).toBe("Bulguksa");
    expect(fixed.changed.en).toBe(true);
  });

  it("data-server에 없는 장소면 멈춘다", () => {
    expect(() => mergeDataServer(place, undefined)).toThrow(/gj1/);
  });
});

describe("data-server 폴더 찾기", () => {
  let base = "";

  /** base 아래에 data/derived/places.json이 있는 클론 폴더를 만든다 */
  function clone(name: string) {
    const dir = join(base, name);
    mkdirSync(join(dir, "data/derived"), { recursive: true });
    writeFileSync(join(dir, "data/derived/places.json"), "{}");
    return dir;
  }

  function setup() {
    base = mkdtempSync(join(tmpdir(), "data-server-dir-"));
    vi.stubEnv("DATA_SERVER_DIR", "");
    return join(base, "yuramit-frontend");
  }

  afterEach(() => {
    vi.unstubAllEnvs();
    if (base) rmSync(base, { recursive: true, force: true });
    base = "";
  });

  it("기본값은 옆 폴더 yuramit-data이고, 옛 이름 data-server로는 되돌아가지 않는다", () => {
    const root = setup();
    clone("data-server");
    expect(() => resolveDataServerDir(root)).toThrow(/yuramit-data/);
    const dir = clone("yuramit-data");
    expect(resolveDataServerDir(root)).toBe(dir);
  });

  it("인자 → DATA_SERVER_DIR 순서로 기본값보다 먼저 쓴다", () => {
    const root = setup();
    clone("yuramit-data");
    const env = clone("from-env");
    const arg = clone("from-arg");
    vi.stubEnv("DATA_SERVER_DIR", env);
    expect(resolveDataServerDir(root)).toBe(env);
    expect(resolveDataServerDir(root, arg)).toBe(arg);
  });

  it("어느 폴더에도 places.json이 없으면 새 이름 경로를 알려 주며 멈춘다", () => {
    const root = setup();
    expect(() => resolveDataServerDir(root)).toThrow(/yuramit-data/);
  });
});

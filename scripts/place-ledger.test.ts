import { describe, expect, it } from "vitest";
import { mergeAdded } from "./add-popular-places.mjs";
import {
  appendActive,
  retiredIds,
  syncLedger,
  today,
} from "./place-ledger.mjs";

const row = (
  id: string,
  status = "active",
  aliasOf = "",
  reason = "",
  firstSeen = "2026-09-27",
) => ({ id, status, aliasOf, firstSeen, reason });

const ledger = [
  row("gj1"),
  row("gj2"),
  row("ro10"),
  row("ctm0000aaaa", "merged", "ro10", "같은 이름"),
  row("nax40", "removed", "", "폐장"),
];
const tombstones = { nax40: { reason: "폐장" } };

describe("id 원장 맞추기(syncLedger)", () => {
  it("새 장소 id는 끝에 active로 붙이고 기존 행 순서 · firstSeen은 그대로 둔다", () => {
    const res = syncLedger(ledger, {
      activeIds: ["gj1", "gj2", "ro10", "ctm1111bbbb"],
      aliases: { ctm0000aaaa: "ro10" },
      tombstones,
      firstSeen: "2026-12-02",
    });
    expect(res.problems).toEqual([]);
    expect(res.added).toEqual(["ctm1111bbbb"]);
    expect(res.changed).toEqual([]);
    expect(res.ledger.slice(0, ledger.length)).toEqual(ledger);
    expect(res.ledger.at(-1)).toEqual(
      row("ctm1111bbbb", "active", "", "", "2026-12-02"),
    );
  });

  it("합친 id는 merged로 바꾸고 남긴 장소 · 까닭을 적는다(행은 지우지 않는다)", () => {
    const res = syncLedger(ledger, {
      activeIds: ["gj1", "ro10"],
      aliases: { ctm0000aaaa: "ro10", gj2: "gj1" },
      tombstones,
      mergeReasons: { gj2: "같은 장소" },
    });
    expect(res.problems).toEqual([]);
    expect(res.changed).toEqual(["gj2"]);
    expect(res.ledger).toHaveLength(ledger.length);
    expect(res.ledger[1]).toEqual(row("gj2", "merged", "gj1", "같은 장소"));
  });

  it("별명 · 묘비 없이 장소에서 빠진 id는 문제로 알리고 행을 그대로 둔다", () => {
    const res = syncLedger(ledger, {
      activeIds: ["gj1", "ro10"],
      aliases: { ctm0000aaaa: "ro10" },
      tombstones,
    });
    expect(res.problems).toEqual([
      "gj2: 장소에서 빠졌는데 별명(place-aliases.json) · 묘비(place-tombstones.json)가 없다",
    ]);
    expect(res.ledger.map((r) => r.id)).toEqual(ledger.map((r) => r.id));
  });

  it("묘비를 적으면 removed로 바꾸고 묘비의 까닭을 적는다", () => {
    const res = syncLedger(ledger, {
      activeIds: ["gj1", "ro10"],
      aliases: { ctm0000aaaa: "ro10" },
      tombstones: { ...tombstones, gj2: { reason: "폐업" } },
    });
    expect(res.problems).toEqual([]);
    expect(res.ledger[1]).toEqual(row("gj2", "removed", "", "폐업"));
  });

  it("별명이 장소에 없는 곳을 가리키거나, 원장에 없는 id에 별명 · 묘비가 있으면 문제다", () => {
    const res = syncLedger(ledger, {
      activeIds: ["gj1", "gj2"],
      aliases: { ctm0000aaaa: "ro10", zz1: "gj1" },
      tombstones,
    });
    expect(res.problems).toEqual(
      expect.arrayContaining([
        "ctm0000aaaa: 별명이 가리키는 ro10이 장소에 없다",
        "zz1: 원장에 없는 id가 별명 · 묘비에 있다",
        "ro10: 장소에서 빠졌는데 별명(place-aliases.json) · 묘비(place-tombstones.json)가 없다",
      ]),
    );
  });

  it("appendActive는 이미 있는 id를 다시 붙이지 않는다", () => {
    expect(appendActive(ledger, ["gj1", "nax40"], "2026-12-02")).toEqual(
      ledger,
    );
    expect(today(new Date("2026-12-01T15:30:00Z"))).toBe("2026-12-02");
  });
});

describe("추가 장소 합치기와 id 원장(mergeAdded ledger)", () => {
  const files = {
    added: [],
    signgu: { gj1: "47130" },
    regions: { regions: [], placeCounts: {} },
    details: {},
    ledger,
  };
  const place = (id: string) => ({
    id,
    ko: id,
    locKo: "경주",
    pickCity: "경주",
    cat: "heal",
    lat: 35.8,
    lng: 129.2,
  });

  it("합친 id · 뺀 id는 다시 넣지 않고 retired에 적는다. 새 id만 넣는다", () => {
    const out = mergeAdded(
      [place("ctm0000aaaa"), place("nax40"), place("ctm1111bbbb")],
      files,
    );
    expect(out.newIds).toEqual(["ctm1111bbbb"]);
    expect(out.retired.map((r) => r.id)).toEqual(["ctm0000aaaa", "nax40"]);
    expect(out.added.map((p) => p.id)).toEqual(["ctm1111bbbb"]);
    expect([...retiredIds(ledger).keys()]).toEqual(["ctm0000aaaa", "nax40"]);
  });

  it("원장을 주지 않으면 지금처럼 이미 있는 id만 건너뛴다", () => {
    const out = mergeAdded([place("nax40")], { ...files, ledger: undefined });
    expect(out.newIds).toEqual(["nax40"]);
    expect(out.retired).toEqual([]);
  });
});

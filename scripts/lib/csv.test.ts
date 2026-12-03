import { describe, expect, it } from "vitest";
import { csvCell, parseCsv, parseCsvRows, toCsv } from "./csv.mjs";

describe("scripts/lib/csv.mjs", () => {
  it("parseCsv: 큰따옴표 안 쉼표 · BOM · 빈 줄 · CRLF를 다룬다", () => {
    const rows = parseCsv('﻿a,b,c\r\n1,"x, y",3\n\n2,"he said ""hi""",\n,,\n');
    expect(rows).toEqual([
      { a: "1", b: "x, y", c: "3" },
      { a: "2", b: 'he said "hi"', c: "" },
    ]);
    expect(parseCsv("")).toEqual([]);
  });

  it("parseCsvRows: 따옴표 칸 안 줄바꿈은 한 칸이고 빈 행도 남긴다", () => {
    expect(parseCsvRows('a,"b\nc"\n\nd')).toEqual([["a", "b\nc"], [""], ["d"]]);
  });

  it("toCsv → parseCsv 왕복, 쉼표 · 따옴표 · 줄바꿈만 감싼다", () => {
    const rows = [
      { id: "a", note: '쉼표, "따옴표"', n: 1 },
      { id: "b", note: "줄\n바꿈", n: undefined },
    ];
    const text = toCsv(rows, ["id", "note", "n"]);
    expect(text).toBe('id,note,n\na,"쉼표, ""따옴표""",1\nb,"줄\n바꿈",\n');
    expect(parseCsv(text)).toEqual([
      { id: "a", note: '쉼표, "따옴표"', n: "1" },
      { id: "b", note: "줄\n바꿈", n: "" },
    ]);
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell(null)).toBe("");
  });
});

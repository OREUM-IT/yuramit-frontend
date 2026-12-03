// scripts/가 함께 쓰는 작은 CSV 도구(RFC 4180: 따옴표 칸 안의 쉼표 · 줄바꿈 · "" 를 처리한다).
// 예전에는 장소 스크립트(apply-badge-lists · add-manual-places)에 따로 있었다. 그 스크립트는 장소 정본 이관(yuramit-data)으로 멈췄다가
// 11단계(정리)에서 지웠고, 이 파일은 남은 스크립트(city-names · names-sheet · build-planner · build-popular-fallback …)가 쓴다.

/** CSV 텍스트 → 행 배열(칸 문자열 배열). 맨 앞 BOM은 뗀다. 빈 행도 그대로 둔다 */
export function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** CSV 텍스트 → 머리행 이름을 키로 한 행 객체 목록. 모든 칸이 빈 행은 건너뛴다 */
export function parseCsv(text) {
  const rows = parseCsvRows(text).filter((r) => r.some((v) => v !== ""));
  if (rows.length === 0) return [];
  const [head, ...body] = rows;
  return body.map((r) =>
    Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])),
  );
}

/** 칸 하나. 쉼표 · 따옴표 · 줄바꿈이 있으면 따옴표로 감싼다 */
export function csvCell(value) {
  const s = String(value ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** 행 객체 목록 → CSV 텍스트(머리행 cols, LF 줄바꿈, 끝 개행) */
export function toCsv(rows, cols) {
  return (
    [cols, ...rows.map((r) => cols.map((c) => r[c]))]
      .map((r) => r.map(csvCell).join(","))
      .join("\n") + "\n"
  );
}

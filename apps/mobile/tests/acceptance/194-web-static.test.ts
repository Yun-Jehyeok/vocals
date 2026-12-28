/// <reference types="node" />
// #194 웹 앱 3 반응형 인수 테스트(QA) — 문서·HTML 틀·소스를 읽어 판정하는 검사.
// 근거: 이슈 #194 "디자인"(디자인이 docs/design.md에 "웹·넓은 화면" 규칙 — 최대 폭, 바깥 바탕색 — 을 더한다)·범위(안전 영역,
//   주소창 높이, 입력 확대)·완료 조건 2·3·5·6, 팀장 결정 T1(docs/decisions.md 2026-12-28: 최대 폭 480~560, 값은 디자인),
//   docs/tech-stack.md 3.13, docs/design.md 1장 원칙 3(글자를 키워도 깨지지 않는다)·13장 safe area. PRD NFR-01.
//
// ---------------------------------------------------------------------------
// 디자인·개발에게 드리는 계약. 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// - docs/design.md 표 한 줄: | `web-max-width` | `<480~560 정수>` | 쓰임 | — 웹 한 단 최대 폭(T1).
//   194-web-layout·194-web-video가 이 값을 기대값으로 읽는다.
// - docs/design.md 표 한 줄: | `web-backdrop` | `<색 토큰 이름 또는 #hex>` | 쓰임 | — 넓은 화면에서 한 단 바깥 바탕.
//   토큰 이름이면 2.1 색 표에 있는 이름이다.
// - 웹 HTML 틀(public/index.html, app/+html.tsx): viewport-fit=cover(#192) 유지. 확대 방지는 입력 글자 16 이상으로 하고
//   viewport로 확대를 막지 않는다(user-scalable=no·maximum-scale 1 없음, 원칙 3: 사용자가 손가락으로 키울 수 있어야 한다).
// - 높이에 동적이 아닌 vh(100vh 등)를 쓰지 않는다(주소창이 있으면 보이는 높이보다 크다). public/index.html·app·src.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const APP_DIR = join(__dirname, "..", "..");
const DESIGN = join(APP_DIR, "..", "..", "docs", "design.md");

function designRow(name: string): string | null {
  const text = readFileSync(DESIGN, "utf8");
  const m = new RegExp("\\|\\s*`" + name + "`\\s*\\|\\s*`?([^`|]+?)`?\\s*\\|").exec(text);
  return m?.[1]?.trim() ?? null;
}
/** 2.1 색 표의 토큰 이름들 */
function colorTokens(): string[] {
  const text = readFileSync(DESIGN, "utf8");
  const start = text.indexOf("### 2.1");
  const end = text.indexOf("### 2.2", start);
  return [...text.slice(start, end).matchAll(/^\|\s*`([a-z-]+)`\s*\|/gm)].map(
    (m) => m[1] as string,
  );
}
function viewportOf(file: string): string {
  const text = readFileSync(join(APP_DIR, file), "utf8");
  const m = /name="viewport"\s+content="([^"]+)"/.exec(text);
  return m?.[1] ?? "";
}
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (/\.(tsx?|css)$/.test(name) && !/\.test\./.test(name)) out.push(full);
  }
  return out;
}
const STATIC_VH = /(^|[^a-z])\d+(\.\d+)?vh\b/;

describe("#194 디자인 규칙: 웹·넓은 화면 — NFR-01 (완료 조건 2, T1)", () => {
  it("NFR-01 docs/design.md에 `web-max-width` 값이 있고 480~560 사이 정수다(T1)", () => {
    const v = designRow("web-max-width");
    expect(v).not.toBeNull();
    const n = Number(String(v).replace(/px$/, ""));
    expect(Number.isInteger(n)).toBe(true);
    expect(n).toBeGreaterThanOrEqual(480);
    expect(n).toBeLessThanOrEqual(560);
  });

  it("NFR-01 docs/design.md에 `web-backdrop`(한 단 바깥 바탕) 값이 있고 색 토큰 이름이거나 #hex다", () => {
    const v = designRow("web-backdrop");
    expect(v).not.toBeNull();
    const value = String(v);
    expect(/^#[0-9A-Fa-f]{6}$/.test(value) || colorTokens().includes(value)).toBe(true);
  });
});

describe("#194 웹 HTML 틀 — NFR-01 (완료 조건 3·6)", () => {
  it.each(["public/index.html", "app/+html.tsx"])(
    "NFR-01 %s viewport: viewport-fit=cover(안전 영역), 확대를 막지 않는다(user-scalable=no·maximum-scale 없음)",
    (file) => {
      const content = viewportOf(file);
      expect(content).toContain("viewport-fit=cover");
      expect(content).toContain("width=device-width");
      expect(content).not.toMatch(/user-scalable\s*=\s*(no|0)/);
      expect(content).not.toMatch(/maximum-scale/);
    },
  );
});

describe("#194 주소창 높이 — NFR-01 (완료 조건 5)", () => {
  it("NFR-01 public/index.html 스타일에 동적이 아닌 vh 높이(100vh 등)가 없다", () => {
    const html = readFileSync(join(APP_DIR, "public", "index.html"), "utf8");
    expect(html).not.toMatch(STATIC_VH);
  });

  it("NFR-01 앱 소스(app·src)에 동적이 아닌 vh 높이가 없다(dvh·svh·lvh 또는 보이는 영역 높이를 쓴다)", () => {
    const bad = [...sourceFiles(join(APP_DIR, "app")), ...sourceFiles(join(APP_DIR, "src"))].filter(
      (f) => STATIC_VH.test(readFileSync(f, "utf8")),
    );
    expect(bad).toEqual([]);
  });
});

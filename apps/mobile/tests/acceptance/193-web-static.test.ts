/// <reference types="node" />
// #193 웹 앱 2 인수 테스트(QA) — 파일을 읽어 판정하는 검사.
// 근거: 이슈 #193 결정 T3(웹 확인 창은 앱 안 대화상자, `window.confirm`은 쓰지 않는다), T7(T-05 https 링크, 웹 주소는 PM 도메인 —
//   #195 P7 답 전이라 앱 설정 값으로 받는다), docs/tech-stack.md 3.12(공개 설정 값은 `.env.example`에 키 이름만)·3.13. PRD NFR-01, TRN-02.
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약. 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// - 앱 코드(apps/mobile/src·app)는 브라우저 기본 창(window.confirm·window.alert·window.prompt, 전역 confirm()·alert()·prompt())을 쓰지 않는다.
//   react-native `Alert.alert(…)`는 이 검사 대상이 아니다(네이티브는 그대로 쓴다. 웹 동작은 193-web-app이 본다).
// - 웹 주소 설정 값 이름은 `EXPO_PUBLIC_WEB_URL`. apps/mobile/.env.example에 키 이름만 있다(값은 비운다, 값은 PM이 #195 뒤 넣는다).
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const APP_DIR = join(__dirname, "..", "..");

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

/** 주석을 지운 코드(주석에 적힌 설명은 판정하지 않는다) */
function code(file: string): string {
  return readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const BROWSER_DIALOG = [
  /\bwindow\s*\.\s*(confirm|alert|prompt)\b/,
  /\bglobalThis\s*\.\s*(confirm|alert|prompt)\b/,
  /\bself\s*\.\s*(confirm|alert|prompt)\s*\(/,
  /(?<![.\w$])(confirm|alert|prompt)\s*\(/,
];

describe("#193 웹 확인 창은 앱 안 대화상자 — NFR-01 (T3)", () => {
  it("NFR-01 앱 코드(src·app)에 브라우저 기본 창(window.confirm·alert·prompt, 전역 confirm()·alert()·prompt())이 없다", () => {
    const hits: string[] = [];
    for (const file of [
      ...sourceFiles(join(APP_DIR, "src")),
      ...sourceFiles(join(APP_DIR, "app")),
    ]) {
      const lines = code(file).split("\n");
      lines.forEach((line, i) => {
        if (BROWSER_DIALOG.some((re) => re.test(line)))
          hits.push(`${relative(APP_DIR, file)}:${i + 1} ${line.trim()}`);
      });
    }
    expect(hits).toEqual([]);
  });
});

describe("#193 웹 주소 설정 값 — TRN-02 (T7)", () => {
  it("TRN-02 apps/mobile/.env.example에 EXPO_PUBLIC_WEB_URL 키가 값 없이 있다", () => {
    const env = readFileSync(join(APP_DIR, ".env.example"), "utf8");
    expect(env).toMatch(/^EXPO_PUBLIC_WEB_URL=\s*$/m);
  });
});

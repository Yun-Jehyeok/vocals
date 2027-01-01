/// <reference types="node" />
// #124 테스트 전용 이메일 로그인 인수 테스트(QA) — 코드·설정을 읽어 판정하는 검사.
// 근거: 이슈 #124 정한 것 1·2·6, 완료 조건 "앱" 정적 2줄, docs/tech-stack.md 3.12(docs PR #125), CLAUDE.md 보안.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const APP_DIR = join(__dirname, "..", "..");
const REPO_DIR = join(APP_DIR, "..", "..");
const FLAG = "EXPO_PUBLIC_DEV_EMAIL_LOGIN";
/** docs/tech-stack.md 3.12 표의 이름(정렬, docs PR #125, #182에서 약관 주소 두 이름 더함 docs PR #183) */
const TABLE_NAMES = [
  "EXPO_PUBLIC_DEV_EMAIL_LOGIN",
  "EXPO_PUBLIC_EAS_PROJECT_ID",
  "EXPO_PUBLIC_PRIVACY_URL",
  "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "EXPO_PUBLIC_SUPABASE_URL",
  "EXPO_PUBLIC_SUPPORT_EMAIL",
  "EXPO_PUBLIC_TERMS_URL",
  "EXPO_PUBLIC_WEB_URL",
];
const SKIP = new Set(["node_modules", ".expo", "tests", "ios", "android"]);
const read = (path: string) => readFileSync(path, "utf8");
const rel = (path: string) => relative(REPO_DIR, path);

/** 앱 코드 파일(테스트 제외): app/, src/ 아래 .ts/.tsx/.js/.jsx */
function appCodeFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir)) {
      if (SKIP.has(name)) continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.[cm]?[jt]sx?$/.test(name) && !/\.(test|spec)\./.test(name)) out.push(path);
    }
  };
  for (const d of ["app", "src"]) walk(join(APP_DIR, d));
  return out;
}
/** 문자열은 남기고 주석만 지운다 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
}

describe("#124 AUTH-01 설정 값 — .env.example·앱 코드·eas.json (tech-stack 3.12)", () => {
  it(`AUTH-01 apps/mobile/.env.example에 ${FLAG}= 키가 값 없이 있다`, () => {
    const lines = read(join(APP_DIR, ".env.example")).split("\n");
    const entries = lines
      .map((l) => /^\s*(EXPO_PUBLIC_[A-Z0-9_]+)\s*=(.*)$/.exec(l))
      .filter((m): m is RegExpExecArray => m !== null)
      .filter((m) => m[1] === FLAG);
    expect(entries).toHaveLength(1);
    expect((entries[0]?.[2] ?? "x").trim()).toBe("");
  });

  it("AUTH-01 앱 코드(apps/mobile/src·app)가 읽는 EXPO_PUBLIC_ 이름은 tech-stack 3.12 표의 여덟 개(TABLE_NAMES)뿐이다(이메일·비밀번호용 설정 값 없음)", () => {
    const names = new Set<string>();
    for (const file of appCodeFiles())
      for (const m of stripComments(read(file)).matchAll(/EXPO_PUBLIC_[A-Z0-9_]+/g))
        names.add(m[0]);
    expect([...names].sort()).toEqual(TABLE_NAMES);
  });

  it(`AUTH-01 ${FLAG}는 process.env.${FLAG} 점 표기로 읽는다(구조 분해 금지, 정한 것 1·src/config.ts 주석)`, () => {
    const hits = appCodeFiles().filter((f) => stripComments(read(f)).includes(FLAG));
    expect(hits.length).toBeGreaterThan(0);
    for (const f of hits) {
      const src = stripComments(read(f));
      const all = src.split(FLAG).length - 1;
      const dotted = (src.match(/process\.env\??\.EXPO_PUBLIC_DEV_EMAIL_LOGIN\b/g) ?? []).length;
      expect({ file: rel(f), all, dotted }).toEqual({ file: rel(f), all, dotted: all });
    }
  });

  it(`AUTH-01 apps/mobile/eas.json이 있으면 build.production.env에 ${FLAG}가 없다(지금은 파일이 없어 통과)`, () => {
    const path = join(APP_DIR, "eas.json");
    if (!existsSync(path)) return;
    const eas = JSON.parse(read(path)) as {
      build?: { production?: { env?: Record<string, unknown> } };
    };
    expect(Object.keys(eas.build?.production?.env ?? {})).not.toContain(FLAG);
  });

  it(`AUTH-01 apps/mobile/README.md에 ${FLAG} 안내가 있다(범위 2, 비밀번호 예시 값 없음)`, () => {
    const text = read(join(APP_DIR, "README.md"));
    expect(text).toContain(FLAG);
    expect(text).not.toMatch(/password\s*[:=]\s*['"]?[^\s'"<>]{4,}/i);
  });
});

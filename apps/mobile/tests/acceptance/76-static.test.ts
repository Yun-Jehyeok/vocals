/// <reference types="node" />
// #76 영상 업로드·재생(Mux) 인수 테스트(QA) — 코드·설정을 읽어 판정하는 검사. 완료 조건 27.
// 근거: 이슈 #76 완료 조건 27, docs/tech-stack.md 3.3 "Mux 비밀값은 이 함수들만 읽고 앱에는 두지 않는다"·3.11·3.12, CLAUDE.md 보안.
// 앱 코드(app/, src/, 앱 설정 파일, .env.example)에 Mux 비밀값 이름과 service role key가 없어야 한다.
// 주석도 센다: 비밀값 이름이 앱 코드에 들어갈 까닭이 없다.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const APP_DIR = join(__dirname, "..", "..");
const REPO_DIR = join(APP_DIR, "..", "..");
const SKIP = new Set(["node_modules", ".expo", "tests", "ios", "android", "dist", "web-build"]);

function appFiles(): string[] {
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
  walk(join(APP_DIR, "app"));
  walk(join(APP_DIR, "src"));
  for (const name of [
    "app.json",
    "app.config.js",
    "app.config.ts",
    "eas.json",
    "babel.config.js",
    "metro.config.js",
    ".env.example",
  ]) {
    const path = join(APP_DIR, name);
    if (existsSync(path)) out.push(path);
  }
  return out;
}

const SECRET_NAMES = [
  "MUX_TOKEN_SECRET",
  "MUX_SIGNING_PRIVATE_KEY",
  "MUX_WEBHOOK_SECRET",
  // service role key(tech-stack 3.11·3.12)
  "service_role",
  "SERVICE_ROLE",
  "sb_secret_",
];

describe("#76 27 NFR-04 앱 코드에 Mux 비밀값 이름과 service role key가 없다", () => {
  it("NFR-04 검사할 앱 파일이 있다(빈 검사가 아니다)", () => {
    const files = appFiles().map((p) => relative(APP_DIR, p));
    expect(files.length).toBeGreaterThan(20);
    expect(files.some((f) => f.startsWith("src/"))).toBe(true);
  });

  it.each(SECRET_NAMES)("NFR-04 앱 코드·설정 어디에도 %s가 없다", (name) => {
    const hits = appFiles()
      .filter((p) => readFileSync(p, "utf8").includes(name))
      .map((p) => relative(REPO_DIR, p));
    expect(hits).toEqual([]);
  });

  it("NFR-04 앱 코드에 Mux 비밀값 형태(EXPO_PUBLIC_MUX_로 시작하는 이름)가 없다 — EXPO_PUBLIC_은 앱에 그대로 들어간다(3.12)", () => {
    const hits = appFiles()
      .filter((p) => /EXPO_PUBLIC_[A-Z_]*MUX/.test(readFileSync(p, "utf8")))
      .map((p) => relative(REPO_DIR, p));
    expect(hits).toEqual([]);
  });

  it("NFR-04 앱 코드가 Mux API(api.mux.com)를 직접 부르지 않는다(업로드 주소·재생 토큰은 서버 함수가 준다)", () => {
    const hits = appFiles()
      .filter((p) => readFileSync(p, "utf8").includes("api.mux.com"))
      .map((p) => relative(REPO_DIR, p));
    expect(hits).toEqual([]);
  });
});

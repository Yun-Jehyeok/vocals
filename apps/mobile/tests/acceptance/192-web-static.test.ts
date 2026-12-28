/// <reference types="node" />
// #192 웹 앱 1 인수 테스트(QA) — 설정·파일을 읽어 판정하는 검사와 웹 export.
// 근거: 이슈 #192 범위·완료 조건 1·2(웹 번들이 뜬다), docs/tech-stack.md 3.13(문서 PR #196 초안), PRD NFR-01, NFR-02.
//   팀장 결정 T8(웹 출력 방식 single·static은 개발이 정한다).
//
// 판정 때 따로 보는 것(렌더 테스트로 볼 수 없다): export 결과를 로컬 정적 서버로 열어 C-02가 보이고, C-02 → 로그인 → 역할 홈까지
//   콘솔에 Uncaught 오류가 없는지(완료 조건 1·2). 실제 브라우저 번들(react-native-web)에서만 드러나는 오류를 본다.
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약. 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// - apps/mobile/package.json dependencies에 react-native-web(expo install이 고르는 버전). react-dom·@expo/metro-runtime은 그대로.
// - app.json expo.web: output은 "single" 또는 "static"(T8). bundler를 적으면 "metro".
// - app/+html.tsx: <html lang="ko">, viewport meta content에 width=device-width, initial-scale=1, viewport-fit=cover.
// - `expo export -p web`(apps/mobile에서, 출력은 저장소 밖 임시 폴더)이 0으로 끝나고 index.html과 JS 번들이 생긴다.
//   네이티브 전용 모듈을 웹에서 그대로 import해 번들이 깨지면 여기서 실패한다.
//   만든 index.html에도 lang="ko"와 위 viewport가 있어야 한다(사용자가 받는 페이지). Expo는 +html.tsx를 output "static"에서만 쓰므로
//   "single"을 고르면 public/index.html 등으로 같은 값을 넣는다.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const APP_DIR = join(__dirname, "..", "..");

function readJson(file: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(APP_DIR, file), "utf8")) as Record<string, unknown>;
}

describe("#192 웹 번들 설정 — NFR-01 (완료 조건 1)", () => {
  it("NFR-01 package.json dependencies에 react-native-web이 있다(react-dom·@expo/metro-runtime 유지)", () => {
    const deps = (readJson("package.json").dependencies ?? {}) as Record<string, string>;
    expect(deps["react-native-web"]).toEqual(expect.any(String));
    expect(deps["react-dom"]).toEqual(expect.any(String));
    expect(deps["@expo/metro-runtime"]).toEqual(expect.any(String));
  });

  it("NFR-01 app.json expo.web.output은 single 또는 static(T8), bundler는 없거나 metro", () => {
    const expo = readJson("app.json").expo as Record<string, unknown>;
    const web = (expo.web ?? null) as Record<string, unknown> | null;
    expect(web).not.toBeNull();
    expect(["single", "static"]).toContain(web?.output);
    if (web && "bundler" in web) expect(web.bundler).toBe("metro");
  });

  // 옛 기준선(138·145·150·155)이 react-native-web 줄과 expo.web 키를 빼고 보는 대신 여기서 정확히 고정한다(QA, 2026-12-28)
  it("NFR-01 react-native-web 범위는 Expo SDK가 고르는 값(expo/bundledNativeModules.json)과 같고 pnpm-lock 항목도 같다", () => {
    const deps = (readJson("package.json").dependencies ?? {}) as Record<string, string>;
    const bundled = JSON.parse(
      readFileSync(require.resolve("expo/bundledNativeModules.json", { paths: [APP_DIR] }), "utf8"),
    ) as Record<string, string>;
    expect(deps["react-native-web"]).toBe(bundled["react-native-web"]);
    const lock = readFileSync(join(APP_DIR, "..", "..", "pnpm-lock.yaml"), "utf8");
    const at = lock.indexOf("\n  apps/mobile:");
    const block = lock.slice(at, lock.indexOf("\n\n", at + 1));
    expect(block).toMatch(
      new RegExp(
        `react-native-web:\\n\\s+specifier: ${deps["react-native-web"]?.replace(/[.~^]/g, "\\$&")}\\n`,
      ),
    );
  });

  it("NFR-01 app.json expo.web에는 #192가 더한 bundler·output·lang·name 네 값만 있다", () => {
    const expo = readJson("app.json").expo as Record<string, unknown>;
    expect(expo.web).toEqual({ bundler: "metro", output: "single", lang: "ko", name: "vocals" });
  });

  it("NFR-02 app/+html.tsx: lang ko, viewport width=device-width·initial-scale=1·viewport-fit=cover", () => {
    const file = join(APP_DIR, "app", "+html.tsx");
    expect(existsSync(file)).toBe(true);
    const src = existsSync(file) ? readFileSync(file, "utf8") : "";
    expect(src).toMatch(/<html[^>]*\blang=\{?\s*["']ko["']/);
    const viewport =
      /name=["']viewport["'][^>]*content=["']([^"']+)["']|content=["']([^"']+)["'][^>]*name=["']viewport["']/.exec(
        src,
      );
    const content = (viewport?.[1] ?? viewport?.[2] ?? "").replace(/\s+/g, "");
    const parts = new Set(content.split(","));
    for (const p of ["width=device-width", "initial-scale=1", "viewport-fit=cover"])
      expect(parts).toContain(p);
  });
});

describe("#192 웹 export — NFR-01 (완료 조건 1)", () => {
  it(
    "NFR-01 `expo export -p web`이 오류 없이 끝나고 index.html과 JS 번들이 생긴다",
    () => {
      const out = mkdtempSync(join(tmpdir(), "qa192-web-export-"));
      try {
        execFileSync("npx", ["expo", "export", "-p", "web", "--output-dir", out], {
          cwd: APP_DIR,
          stdio: "pipe",
          timeout: 15 * 60_000,
          env: {
            ...process.env,
            CI: "1",
            EXPO_NO_TELEMETRY: "1",
            EXPO_PUBLIC_SUPABASE_URL: "https://qa192testref.supabase.co",
            EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_qa192_test_key",
          },
        });
        expect(existsSync(join(out, "index.html"))).toBe(true);
        const js: string[] = [];
        const walk = (dir: string) => {
          for (const name of readdirSync(dir)) {
            const p = join(dir, name);
            if (statSync(p).isDirectory()) walk(p);
            else if (name.endsWith(".js")) js.push(p);
          }
        };
        walk(out);
        expect(js.length).toBeGreaterThan(0);
        const html = readFileSync(join(out, "index.html"), "utf8");
        expect(html).toMatch(/<html[^>]*lang=["']ko["']/);
        const vp = /<meta[^>]*name=["']viewport["'][^>]*>/.exec(html)?.[0] ?? "";
        for (const p of ["width=device-width", "initial-scale=1", "viewport-fit=cover"])
          expect(vp.replace(/\s+/g, "")).toContain(p);
      } finally {
        rmSync(out, { recursive: true, force: true });
      }
    },
    16 * 60_000,
  );
});

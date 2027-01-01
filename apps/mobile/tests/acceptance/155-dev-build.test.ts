/// <reference types="node" />
// #155 [기능] 개발용 빌드 설정(EAS, 번들 ID com.bbak.vocals) — 인수 테스트(QA), 설정·문서를 읽어 판정하는 검사.
// 근거: 이슈 #155 완료 조건 "레포 안에서 확인" 1~10(11번 `pnpm check`는 판정 때 직접 실행),
//   docs/tech-stack.md 3.9 "개발용 빌드"(docs PR #156), docs/decisions.md 2026-12-21 #155 (1)~(7),
//   docs/tech-stack.md 3.12 "테스트 전용 이메일 로그인이 출시 앱에 나오지 않는 근거". PRD NFR-01, NOTI-01, NFR-03.
// PM 실기기 확인 4줄(eas build·설치·로그인 돌아오기·720p·푸시)은 레포 밖이라 여기서 보지 않는다(PM 보고로 판정).
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약. 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// app.json(expo)
//   - ios는 { bundleIdentifier: "com.bbak.vocals" } 하나만. android는 package: "com.bbak.vocals"와
//     googleServicesFile: "./google-services.json" 두 키(#158: google-services.json이 레포에 들어와 반드시 연결).
//   - #158(PM eas init 커밋 bb21789) 뒤: owner·extra.eas.projectId는 PM의 eas init 값 그대로, extra는 eas·router 두 키만
//     (router = { asyncRoutes: { web: true } }, eas init이 씀). updates·runtimeVersion은 여전히 없다.
//   - 그 밖의 키는 main(b27305e) 그대로. google-services.json 내용·expo config 검사는 158-firebase-config.test.ts.
//   - `npx expo config --json --type public`으로 해석한 설정에도 같은 값이 나와야 한다.
// eas.json(apps/mobile/eas.json, JSON)
//   - 최상위 키는 cli·build만. cli = { appVersionSource: "remote" }(그 밖의 cli 키는 허용, version 등).
//   - build의 프로필은 development 하나. developmentClient: true, distribution: "internal",
//     node: "22" 또는 "22.x" / "22.x.y", pnpm: "10.34.9"(루트 packageManager와 같음).
//   - 어디에도 env 키가 없고, 파일 글자에 EXPO_PUBLIC_DEV_EMAIL_LOGIN이 없다. channel(EAS Update)도 없다.
// package.json: dependencies에 expo-dev-client = ~58.0.x, expo가 고르는 범위(bundledNativeModules.json, 지금 ~58.0.21) 안(patch는 그 이상 허용).
//   그 밖의 dependencies·devDependencies는 main 그대로(추가·제거·버전 변경 없음). expo-updates 없음. pnpm-lock.yaml도 맞춘다.
// .gitignore: `*firebase-adminsdk*.json` 한 줄. google-services.json은 무시하지 않는다(커밋할 파일).
// .github/workflows/: #155 작업 브랜치(`<접두>/155-...`)에서 main과의 merge-base 대비 변경 없음.
// apps/mobile/README.md: 제목에 "개발용 빌드"가 든 절 하나에 eas-cli 설치, eas login, eas init, .env의
//   EXPO_PUBLIC_EAS_PROJECT_ID, `eas build --profile development --platform android`, start:tunnel이 모두 있다.
//   첫 문단의 "(개발용 빌드·스토어 빌드는 다른 이슈)" 문장은 정리한다. 프로젝트 ID·키 실제 값은 적지 않는다.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import YAML from "yaml";

const APP_DIR = join(__dirname, "..", "..");
const REPO_DIR = join(APP_DIR, "..", "..");
const BUNDLE_ID = "com.bbak.vocals";
const FLAG = "EXPO_PUBLIC_DEV_EMAIL_LOGIN";

const read = (path: string) => readFileSync(path, "utf8");
const git = (args: string[]) =>
  execFileSync("git", args, { cwd: REPO_DIR, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const tryGit = (args: string[]): string | null => {
  try {
    return git(args);
  } catch {
    return null;
  }
};

type Json = Record<string, unknown>;
const appExpo = (): Json => (JSON.parse(read(join(APP_DIR, "app.json"))) as { expo: Json }).expo;
const EAS_PATH = join(APP_DIR, "eas.json");
const eas = (): Json => {
  if (!existsSync(EAS_PATH)) throw new Error("apps/mobile/eas.json이 없다");
  return JSON.parse(read(EAS_PATH)) as Json;
};
const pkg = () =>
  JSON.parse(read(join(APP_DIR, "package.json"))) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
const omit = (obj: Json, keys: string[]) =>
  Object.fromEntries(Object.entries(obj).filter(([k]) => !keys.includes(k)));

/** 값 안의 모든 객체 키(깊이 무관) */
function allKeys(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v) => allKeys(v, out));
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      out.push(k);
      allKeys(v, out);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// app.json — 완료 조건 1~3
// ---------------------------------------------------------------------------

describe("#155 app.json 번들 ID — NFR-01 (완료 조건 1)", () => {
  it("NFR-01 expo.ios.bundleIdentifier가 com.bbak.vocals다", () => {
    expect((appExpo().ios as Json | undefined)?.bundleIdentifier).toBe(BUNDLE_ID);
  });

  it("NFR-01 expo.android.package가 com.bbak.vocals다", () => {
    expect((appExpo().android as Json | undefined)?.package).toBe(BUNDLE_ID);
  });

  it("NFR-01 ios에는 bundleIdentifier와 뒤 이슈가 더한 키(#164 config, #163 usesAppleSignIn)만, android에는 package·googleServicesFile 두 키만 있다(#158)", () => {
    const iosKeys = Object.keys((appExpo().ios as Json | undefined) ?? {});
    expect(iosKeys).toContain("bundleIdentifier");
    for (const k of iosKeys) expect(["bundleIdentifier", "config", "usesAppleSignIn"]).toContain(k);
    const android = (appExpo().android as Json | undefined) ?? {};
    expect(Object.keys(android).sort()).toEqual(["googleServicesFile", "package"]);
  });

  it("NOTI-01 android.googleServicesFile이 ./google-services.json이고 그 파일이 레포에 있다(#158, tech-stack 3.9)", () => {
    const file = ((appExpo().android as Json | undefined) ?? {}).googleServicesFile;
    expect(file).toBe("./google-services.json");
    expect(existsSync(join(APP_DIR, "google-services.json"))).toBe(true);
    expect(git(["ls-files", "apps/mobile/google-services.json"]).trim()).toBe(
      "apps/mobile/google-services.json",
    );
  });

  it("NFR-01 Expo가 해석한 설정(npx expo config --type public)에도 ios.bundleIdentifier·android.package가 com.bbak.vocals다", () => {
    const out = execFileSync(
      join(APP_DIR, "node_modules", ".bin", "expo"),
      ["config", "--json", "--type", "public"],
      {
        cwd: APP_DIR,
        encoding: "utf8",
        env: { ...process.env, CI: "1", EXPO_NO_TELEMETRY: "1", EXPO_OFFLINE: "1" },
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 60_000,
      },
    );
    const config = JSON.parse(out.slice(out.indexOf("{"))) as Json;
    expect((config.ios as Json | undefined)?.bundleIdentifier).toBe(BUNDLE_ID);
    expect((config.android as Json | undefined)?.package).toBe(BUNDLE_ID);
    expect(config.scheme).toBe("vocals");
    expect(config.sdkVersion).toMatch(/^58\./);
  }, 60_000);
});

describe("#155 app.json 기존 값 그대로 — NFR-01 (완료 조건 2)", () => {
  // #164(파일럿 배포 빌드)가 version·expo-image-picker 문구·updates·runtimeVersion을 바꾼다. 그 값은 164-pilot-build.test.ts가 본다.
  it("NFR-01 ios·android·owner·extra와 #164가 바꾸는 version·plugins·updates·runtimeVersion을 뺀 expo 값이 main(b27305e)과 같다: name·slug·scheme 등, 새 키 없음", () => {
    const changedBy164 = ["version", "plugins", "updates", "runtimeVersion"];
    // #192(2026-12-28)가 expo.web 키 하나를 더한다. 그 값은 192-web-static.test.ts가 정확히 본다(QA)
    expect(omit(appExpo(), ["ios", "android", "owner", "extra", "web", ...changedBy164])).toEqual(
      omit(BASELINE_EXPO, changedBy164),
    );
  });

  it("NFR-01 main(b27305e)의 plugins가 순서대로 모두 남아 있다(expo-image-picker 옵션은 #164가 바꿈)", () => {
    const names = ((appExpo().plugins as unknown[]) ?? []).map((p) =>
      Array.isArray(p) ? p[0] : p,
    );
    const baseline = BASELINE_EXPO.plugins.map((p) => (Array.isArray(p) ? p[0] : p));
    expect(names.filter((n) => baseline.includes(n))).toEqual(baseline);
  });

  it("NFR-01 plugins에 expo-notifications·react-native-compressor가 그대로 있다", () => {
    const names = ((appExpo().plugins as unknown[]) ?? []).map((p) =>
      Array.isArray(p) ? p[0] : p,
    );
    expect(names).toEqual(
      expect.arrayContaining(["expo-notifications", "react-native-compressor"]),
    );
  });
});

// #155 완료 조건 3의 "updates·runtimeVersion 없음"은 #164(EAS Update, T1 A)가 바꿨다 → 164-pilot-build.test.ts
describe("#155/#158 app.json eas init 값은 PM 값 그대로 — NFR-01 (#155 완료 조건 3, #158 완료 조건 2)", () => {
  it("NFR-01 expo.owner가 PM eas init 값(bb21789) 그대로다", () => {
    expect(appExpo().owner).toBe(EAS_INIT.owner);
  });

  it("NFR-01 expo.extra.eas.projectId가 PM eas init 값(bb21789) 그대로이고 uuid 형식이다(가짜 값 금지)", () => {
    const extra = appExpo().extra as { eas?: { projectId?: unknown } } | undefined;
    expect(extra?.eas?.projectId).toMatch(UUID);
    expect(extra?.eas?.projectId).toBe(EAS_INIT.projectId);
  });

  it("NFR-01 expo.extra는 eas·router 두 키뿐이고 값이 eas init이 쓴 그대로다", () => {
    expect(appExpo().extra).toEqual({
      router: { asyncRoutes: { web: true } },
      eas: { projectId: EAS_INIT.projectId },
    });
  });
});

// ---------------------------------------------------------------------------
// eas.json — 완료 조건 4~6
// ---------------------------------------------------------------------------

describe("#155 eas.json development 프로필 — NFR-01 (완료 조건 4)", () => {
  const dev = () => ((eas().build as Json | undefined)?.development as Json | undefined) ?? {};

  it("NFR-01 apps/mobile/eas.json이 있고 JSON으로 읽힌다(루트가 아니라 앱 폴더)", () => {
    expect(existsSync(EAS_PATH)).toBe(true);
    expect(() => eas()).not.toThrow();
    expect(existsSync(join(REPO_DIR, "eas.json"))).toBe(false);
  });

  it("NFR-01 build.development.developmentClient가 true다", () => {
    expect(dev().developmentClient).toBe(true);
  });

  it('NFR-01 build.development.distribution이 "internal"이다', () => {
    expect(dev().distribution).toBe("internal");
  });

  it("NFR-01 build.development.node가 22대 버전이다", () => {
    expect(dev().node).toMatch(/^22(\.\d+){0,2}$/);
  });

  it("NFR-01 build.development.pnpm이 10.34.9이고 루트 package.json packageManager와 같다", () => {
    const root = JSON.parse(read(join(REPO_DIR, "package.json"))) as { packageManager: string };
    expect(dev().pnpm).toBe("10.34.9");
    expect(root.packageManager).toBe(`pnpm@${dev().pnpm as string}`);
  });

  it('NFR-01 cli.appVersionSource가 "remote"다', () => {
    expect((eas().cli as Json | undefined)?.appVersionSource).toBe("remote");
  });

  it("NFR-01 최상위 키는 cli·build뿐이다(submit 없음)", () => {
    expect(Object.keys(eas()).sort()).toEqual(["build", "cli"]);
  });

  // channel은 #164가 preview·production에 더한다(development에는 없음) → 164-pilot-build.test.ts
  it("NFR-01 development 프로필에 channel이 없고, eas.json 어디에도 runtimeVersion이 없다(app.json에 둔다)", () => {
    expect(Object.keys(dev())).not.toContain("channel");
    expect(allKeys(eas())).not.toContain("runtimeVersion");
  });
});

describe("#155 eas.json에 env가 없다 — NFR-01 (완료 조건 5, tech-stack 3.12)", () => {
  it("NFR-01 어떤 프로필·어떤 깊이에도 env 키가 없다", () => {
    expect(allKeys(eas())).not.toContain("env");
  });

  it(`NFR-01 eas.json 글자에 ${FLAG}가 없다`, () => {
    expect(read(EAS_PATH)).not.toContain(FLAG);
  });
});

// #155 완료 조건 6 "preview·production 없음"은 #164가 두 프로필을 더해 바뀌었다. 프로필 목록은 164-pilot-build.test.ts가 본다.
describe("#155 eas.json development 프로필 유지 — NFR-01 (완료 조건 6, #164 이후)", () => {
  it("NFR-01 build에 development 프로필이 있다", () => {
    expect(Object.keys((eas().build as Json | undefined) ?? {})).toContain("development");
  });
});

// ---------------------------------------------------------------------------
// 의존성 — 완료 조건 7
// ---------------------------------------------------------------------------

describe("#155 expo-dev-client 의존성 — NFR-01 (완료 조건 7)", () => {
  const bundled = () =>
    JSON.parse(
      read(require.resolve("expo/bundledNativeModules.json", { paths: [APP_DIR] })),
    ) as Record<string, string>;

  it("NFR-01 dependencies에 expo-dev-client가 SDK 58 버전(~58.x)으로 있고, npx expo install이 고르는 범위(bundledNativeModules) 안이다", () => {
    const v = pkg().dependencies?.["expo-dev-client"] ?? "";
    expect(v).toMatch(/^~58\.\d+\.\d+$/);
    // pnpm은 받은 버전으로 저장한다(~58.0.21 → ~58.0.23). 같은 major.minor이고 patch가 기준 이상이면 expo install --check가 받는다
    const [vMaj, vMin, vPatch] = v.slice(1).split(".").map(Number);
    const [bMaj, bMin, bPatch] = (bundled()["expo-dev-client"] ?? "")
      .replace(/^[~^]/, "")
      .split(".")
      .map(Number);
    expect({ major: vMaj, minor: vMin }).toEqual({ major: bMaj, minor: bMin });
    expect(vPatch).toBeGreaterThanOrEqual(bPatch as number);
  });

  it("NFR-01 expo-dev-client는 devDependencies가 아니다(앱 네이티브 빌드에 들어간다)", () => {
    expect(Object.keys(pkg().devDependencies ?? {})).not.toContain("expo-dev-client");
  });

  it("NFR-01 expo-dev-client(#155)·expo-updates(#164) 말고는 의존성이 main(b27305e)과 같다: 다른 추가·제거·버전 변경 없음", () => {
    const p = pkg();
    const deps = { ...(p.dependencies ?? {}) };
    delete deps["expo-dev-client"];
    // #164 T1 A(EAS Update)로 더해지는 한 줄. 그 버전은 164-pilot-build.test.ts(QA)
    delete deps["expo-updates"];
    // #192(2026-12-28, 이슈 #192 범위)으로 react-native-web 한 줄이 더해진다. 그 버전은 192-web-static.test.ts가 본다(QA)
    delete deps["react-native-web"];
    // #195(2027-01-01, 이슈 #195 범위: wrangler는 의존성이든 npx든 개발 판단)으로 devDependencies에 wrangler 한 줄이 더해질 수 있다. 그 줄은 195-web-deploy.test.ts가 본다(QA)
    const devDeps = { ...(p.devDependencies ?? {}) };
    delete devDeps["wrangler"];
    expect({ dependencies: deps, devDependencies: devDeps }).toEqual(BASELINE_DEPS);
  });

  it("NFR-01 pnpm-lock.yaml의 apps/mobile 항목에 같은 범위의 expo-dev-client가 있고, 설치된 패키지가 58.x다", () => {
    const lock = YAML.parse(read(join(REPO_DIR, "pnpm-lock.yaml"))) as {
      importers: Record<
        string,
        { dependencies?: Record<string, { specifier: string; version: string }> }
      >;
    };
    const entry = lock.importers["apps/mobile"]?.dependencies?.["expo-dev-client"];
    expect(entry?.specifier).toBe(pkg().dependencies?.["expo-dev-client"]);
    const installed = JSON.parse(
      read(require.resolve("expo-dev-client/package.json", { paths: [APP_DIR] })),
    ) as { version: string };
    expect(installed.version).toMatch(/^58\./);
  });
});

// ---------------------------------------------------------------------------
// 비밀값·키 파일 — 완료 조건 8
// ---------------------------------------------------------------------------

describe("#155 .gitignore와 키 파일 — NOTI-01 (완료 조건 8)", () => {
  it("NOTI-01 .gitignore에 *firebase-adminsdk*.json 줄이 있다", () => {
    const lines = read(join(REPO_DIR, ".gitignore"))
      .split("\n")
      .map((l) => l.trim());
    expect(lines).toContain("*firebase-adminsdk*.json");
  });

  it.each([
    "vocals-pilot-firebase-adminsdk-abc12-0123456789.json",
    "apps/mobile/vocals-pilot-firebase-adminsdk-abc12-0123456789.json",
  ])("NOTI-01 FCM V1 서비스 계정 키 이름(%s)은 git이 무시한다", (path) => {
    expect(() => git(["check-ignore", "-q", "--no-index", path])).not.toThrow();
  });

  it("NOTI-01 apps/mobile/google-services.json은 무시하지 않는다(공개 식별자, 커밋할 파일)", () => {
    // 무시되지 않으면 종료 코드 1 → throw
    expect(() =>
      git(["check-ignore", "-q", "--no-index", "apps/mobile/google-services.json"]),
    ).toThrow();
  });

  it("NOTI-01 레포에 서비스 계정 키·keystore·.p8·.p12·프로비저닝 파일이 없다", () => {
    const tracked = git(["ls-files"]).split("\n").filter(Boolean);
    const bad = tracked.filter((f) =>
      /(firebase-adminsdk[^/]*\.json|\.keystore|\.jks|\.p8|\.p12|\.mobileprovision|credentials\.json)$/i.test(
        f,
      ),
    );
    expect(bad).toEqual([]);
  });

  it("NOTI-01 추적되는 JSON 파일 중 서비스 계정 키 모양(type service_account + private_key)이 없다", () => {
    const jsons = git(["ls-files", "*.json"]).split("\n").filter(Boolean);
    const bad = jsons.filter((f) => {
      const path = join(REPO_DIR, f);
      if (!existsSync(path)) return false;
      const text = read(path);
      return /"type"\s*:\s*"service_account"/.test(text) || /"private_key"\s*:/.test(text);
    });
    expect(bad).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// CI — 완료 조건 9
// ---------------------------------------------------------------------------

// 이 판정은 #155 작업이 CI를 바꾸지 않았는지 보는 것이라 #155 작업 브랜치에서만 뜻이 있다(#190, QA).
// #155 merge 뒤 다른 PR의 CI 변경은 CLAUDE.md 승인 항목(CI 설정 변경)이고 `.github/`가 하네스 경로라
// harness 라벨 검사(scripts/check-harness-change.ts, CI "Harness change label" 단계)가 따로 지킨다.
// 브랜치: CI(pull_request)는 GITHUB_HEAD_REF, 로컬은 현재 브랜치. 알 수 없으면(detached 등) 판정한다(모르면 강제).
const headBranch = (): string | null => {
  const ref = process.env.GITHUB_HEAD_REF?.trim();
  if (ref) return ref;
  const local = tryGit(["rev-parse", "--abbrev-ref", "HEAD"])?.trim();
  return local && local !== "HEAD" ? local : null;
};
const ISSUE_BRANCH = /^[a-z]+\/155-/;
const branch = headBranch();
const onIssueBranch = branch === null || ISSUE_BRANCH.test(branch);

describe("#155 GitHub Actions 변경 없음 — NFR-01 (완료 조건 9)", () => {
  (onIssueBranch ? it : it.skip)(
    "NFR-01 #155 작업 브랜치에서 .github/workflows/가 origin/main과의 merge-base 대비 바뀌지 않았다(작업 트리 포함)",
    () => {
      const base = tryGit(["merge-base", "origin/main", "HEAD"])?.trim();
      if (!base) {
        // CI는 fetch-depth: 0이라 기준이 있다. 로컬에서 기준이 없으면: git fetch origin +main:refs/remotes/origin/main
        console.warn("#155: origin/main이 없어 workflows 비교를 건너뜀");
        return;
      }
      expect(git(["diff", "--name-only", base, "--", ".github/workflows"]).trim()).toBe("");
      expect(git(["ls-files", "--others", "--exclude-standard", ".github/workflows"]).trim()).toBe(
        "",
      );
    },
  );
});

// ---------------------------------------------------------------------------
// README — 완료 조건 10
// ---------------------------------------------------------------------------

describe("#155 apps/mobile/README.md 개발용 빌드 절 — NFR-01 (완료 조건 10)", () => {
  const readme = () => read(join(APP_DIR, "README.md"));
  /** 제목에 "개발용 빌드"가 든 절(다음 같은 단계 이상 제목 전까지) */
  const section = () => {
    const lines = readme().split("\n");
    const start = lines.findIndex((l) => /^#{2,3}\s.*개발용 빌드/.test(l));
    if (start < 0) throw new Error('README에 제목에 "개발용 빌드"가 든 절이 없다');
    const level = (/^(#+)/.exec(lines[start] as string)?.[1] ?? "##").length;
    let end = lines.length;
    for (let i = start + 1; i < lines.length; i++) {
      const m = /^(#+)\s/.exec(lines[i] as string);
      if (m && (m[1] as string).length <= level) {
        end = i;
        break;
      }
    }
    return lines.slice(start, end).join("\n");
  };

  it.each([
    ["eas-cli 설치", /npm install -g eas-cli|npm i -g eas-cli/],
    ["eas login", /eas login/],
    ["eas init", /eas init/],
    [
      ".env의 EXPO_PUBLIC_EAS_PROJECT_ID",
      /\.env[\s\S]*EXPO_PUBLIC_EAS_PROJECT_ID|EXPO_PUBLIC_EAS_PROJECT_ID[\s\S]*\.env/,
    ],
    [
      "eas build --profile development --platform android",
      /eas build --profile development --platform android/,
    ],
    ["start:tunnel로 연결", /start:tunnel/],
  ])("NFR-01 개발용 빌드 절에 %s가 있다", (_name, pattern) => {
    expect(section()).toMatch(pattern);
  });

  it("NFR-01 첫 문단의 '(개발용 빌드·스토어 빌드는 다른 이슈)' 문장이 정리됐다", () => {
    expect(readme()).not.toContain("개발용 빌드·스토어 빌드는 다른 이슈");
  });

  it("NOTI-01 README에 EAS 프로젝트 ID·키의 실제 값이 없다", () => {
    const text = readme();
    expect(text).not.toMatch(/EXPO_PUBLIC_EAS_PROJECT_ID\s*=\s*[0-9a-f]{8}-[0-9a-f]{4}/i);
    expect(text).not.toMatch(/"projectId"\s*:\s*"[0-9a-f]{8}-/i);
    expect(text).not.toMatch(/"private_key"\s*:|BEGIN [A-Z ]*PRIVATE KEY/);
  });
});

// ---------------------------------------------------------------------------
// Expo Go 흐름 유지(판정 때 보강): expo-dev-client가 직접 의존성이면 `expo start`가 개발용 빌드 모드로 켜진다
// (@expo/cli start/resolveOptions: --dev-client·--go가 없고 hasDirectDevClientDependency면 devClient).
// 그래서 Expo Go로 여는 안내(apps/mobile/README "내 컴퓨터에서 실행하기", Maestro README 3단계)의
// 시작 명령에는 `--go`가 붙어 있어야 한다. 개발용 빌드 절의 start:tunnel은 `--go` 없이 둔다.
// ---------------------------------------------------------------------------

/** 코드 블록 안의 `pnpm --filter @vocals/mobile start…` 명령 줄 */
const startCommands = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /^pnpm --filter @vocals\/mobile start(:tunnel)?(\s|$)/.test(l));

describe("#155 Expo Go 시작 명령에 --go가 붙어 있다 — NFR-01 (완료 조건 11, 기존 Expo Go 흐름)", () => {
  it("NFR-01 expo-dev-client가 apps/mobile의 직접 의존성이다(= --go 없이 켜면 개발용 빌드 모드)", () => {
    expect(pkg().dependencies?.["expo-dev-client"]).toBeDefined();
  });

  it("NFR-01 apps/mobile/README의 개발용 빌드 절 밖 시작 명령은 모두 --go가 붙어 있다", () => {
    const text = read(join(APP_DIR, "README.md"));
    const start = text.search(/^#{2,3}\s.*개발용 빌드/m);
    expect(start).toBeGreaterThan(0);
    const rest = text.slice(start);
    const nextH2 = rest.slice(1).search(/^##\s/m);
    const outside = text.slice(0, start) + (nextH2 >= 0 ? rest.slice(nextH2 + 1) : "");
    const cmds = startCommands(outside);
    expect(cmds.length).toBeGreaterThanOrEqual(2);
    for (const c of cmds) expect(c).toMatch(/\s--go(\s|$)/);
  });

  it("NFR-01 apps/mobile/README의 개발용 빌드 절 start:tunnel에는 --go가 없다", () => {
    const text = read(join(APP_DIR, "README.md"));
    const start = text.search(/^#{2,3}\s.*개발용 빌드/m);
    const rest = text.slice(start);
    const nextH2 = rest.slice(1).search(/^##\s/m);
    const section = nextH2 >= 0 ? rest.slice(0, nextH2 + 1) : rest;
    const cmds = startCommands(section);
    expect(cmds.length).toBeGreaterThanOrEqual(1);
    for (const c of cmds) expect(c).not.toMatch(/\s--go(\s|$)/);
  });

  it("NFR-01 Maestro README(Expo Go, openLink APP_URL)의 시작 명령은 모두 --go가 붙어 있다", () => {
    const cmds = startCommands(read(join(__dirname, "maestro", "README.md")));
    expect(cmds.length).toBeGreaterThanOrEqual(1);
    for (const c of cmds) expect(c).toMatch(/\s--go(\s|$)/);
  });
});

// 2026-12-21 PM eas init 커밋(bb21789)의 owner·extra.eas.projectId 그대로(QA가 복사, 공개 식별자 — 비밀값 아님)
const EAS_INIT = { owner: "dbswpgur2", projectId: "ddd1311a-7777-42d1-bfbc-0abb9f2cdf2d" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// 2026-12-21 origin/main(b27305e) apps/mobile/app.json expo 그대로(QA가 복사)
const BASELINE_EXPO = {
  name: "vocals",
  slug: "vocals",
  scheme: "vocals",
  version: "0.0.0",
  orientation: "portrait",
  userInterfaceStyle: "light",
  plugins: [
    "expo-router",
    [
      "expo-image-picker",
      {
        photosPermission: "프로필 사진을 고르려면 사진 보관함 접근이 필요해요.",
        cameraPermission: false,
        microphonePermission: false,
      },
    ],
    "expo-notifications",
    "react-native-compressor",
  ],
};

// 2026-12-21 origin/main(b27305e) apps/mobile/package.json 그대로(QA가 복사)
const BASELINE_DEPS = {
  dependencies: {
    "@expo-google-fonts/noto-sans-kr": "^0.4.4",
    "@expo/log-box": "^58.0.15",
    "@expo/metro-runtime": "~58.0.17",
    "@expo/vector-icons": "^15.1.1",
    "@noble/ciphers": "^1.3.0",
    "@react-native-async-storage/async-storage": "2.2.0",
    "@react-native-community/datetimepicker": "9.2.1",
    "@supabase/supabase-js": "^2.119.2",
    "@vocals/shared": "workspace:*",
    expo: "~58.0.26",
    "expo-auth-session": "~58.0.19",
    "expo-clipboard": "~58.0.4",
    "expo-constants": "~58.0.16",
    "expo-crypto": "~58.0.8",
    "expo-device": "~58.0.5",
    "expo-file-system": "~58.0.14",
    "expo-font": "~58.0.12",
    "expo-image-manipulator": "~58.0.16",
    "expo-image-picker": "~58.0.10",
    "expo-linking": "~58.0.17",
    "expo-notifications": "~58.1.11",
    "expo-router": "~58.0.32",
    "expo-secure-store": "~58.0.3",
    "expo-splash-screen": "~58.0.14",
    "expo-status-bar": "~58.0.5",
    "expo-video": "~58.0.14",
    "expo-web-browser": "~58.1.0",
    react: "19.3.0",
    "react-dom": "19.3.0",
    "react-native": "0.88.1",
    "react-native-compressor": "1.19.4",
    "react-native-safe-area-context": "~5.11.1",
    "react-native-screens": "~4.30.1",
  },
  devDependencies: {
    "@expo/ngrok": "^4.1.0",
    "@testing-library/react-native": "^14.1.0",
    "@types/jest": "^30.0.0",
    "@types/react": "~19.3.0",
    jest: "^30.5.2",
    "jest-expo": "~58.0.15",
    "test-renderer": "^1.3.1",
    yaml: "^1.10.3",
  },
};

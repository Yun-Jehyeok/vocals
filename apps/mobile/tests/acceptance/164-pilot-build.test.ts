/// <reference types="node" />
// #164 [기능] 파일럿 배포 빌드 프로필과 iOS 설정 점검 — 인수 테스트(QA), 설정 파일을 읽어 판정하는 검사.
// 근거: 이슈 #164 완료 조건 1~9, docs/tech-stack.md 3.9 "파일럿 배포 빌드"(docs PR #165),
//   docs/decisions.md 2026-12-22 #162, docs/tech-stack.md 3.12(EXPO_PUBLIC_DEV_EMAIL_LOGIN). PRD NFR-01, NFR-02, HW-09.
// 9번(`pnpm check`, 기존 로그인·영상 고르기·푸시 등록 테스트 그대로 통과)은 판정 때 직접 실행한다.
// PM 실기기 확인(TestFlight 설치, 카카오·애플 로그인, [새로 촬영] 권한 창, 720p 업로드, 푸시)은 레포 밖이라 보지 않는다.
//
// 결정 대기 항목은 추천안 기준으로 썼다(2026-12-22 QA 작성 시점, PM·팀장 답 없음). 결정이 다르면 QA가 고친다.
//   - P1 Android 파일럿 배포: A) EAS 내부 배포 APK(추천) → production.android = distribution internal + buildType apk
//   - P2 앱 아이콘·스플래시: A) 기본값(추천) → 아이콘·스플래시는 이 테스트가 보지 않는다
//   - T1 EAS Update: A) 쓴다(추천) → 완료 조건 8을 검사한다
//   - T2 앱 버전 0.1.0(추천) → 완료 조건 7
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약. 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// eas.json(apps/mobile/eas.json)
//   - build 프로필은 development·preview·production 셋. development는 #155 그대로(값을 바꾸지 않음, channel 없음).
//   - 세 프로필의 node·pnpm이 같다(지금 development 값: node 22대, pnpm 10.34.9).
//   - preview: distribution "internal", android.buildType "apk", environment "preview", channel "preview".
//   - production: environment "production", autoIncrement true, channel "production".
//     iOS 스토어 배포: production.distribution과 production.ios.distribution은 없거나 "store".
//     Android(P1 A): production.android.distribution "internal", production.android.buildType "apk".
//   - preview·production에 developmentClient: true가 없다(개발용 빌드가 아님).
//   - 어디에도 env 키가 없고 파일 글자에 EXPO_PUBLIC_DEV_EMAIL_LOGIN이 없다. cli.appVersionSource "remote" 유지.
// app.json(expo)
//   - version "0.1.0". ios.config.usesNonExemptEncryption false.
//   - expo-image-picker 플러그인 photosPermission·cameraPermission·microphonePermission이 모두 문자열(false 아님).
//     이슈 문구(디자인이 다듬어도 됨): 사진 "프로필 사진과 숙제 영상을 고르려면 사진 보관함 접근이 필요해요."
//       카메라 "숙제 영상을 촬영하려면 카메라 접근이 필요해요." 마이크 "숙제 영상을 소리와 함께 촬영하려면 마이크 접근이 필요해요."
//     다듬은 문구도 받도록 낱말로 본다: 사진(사진·영상), 카메라(카메라·촬영), 마이크(마이크·소리), 모두 "~요."로 끝나는 한국어.
//   - runtimeVersion = { policy: "fingerprint" }, updates.url = "https://u.expo.dev/" + extra.eas.projectId.
//   - `npx expo config --type introspect`(설정 플러그인을 돌린 결과)에 iOS Info.plist
//     NSPhotoLibraryUsageDescription·NSCameraUsageDescription·NSMicrophoneUsageDescription(위 문구),
//     ITSAppUsesNonExemptEncryption false, CFBundleShortVersionString 0.1.0이 나오고,
//     Android 권한에 RECORD_AUDIO가 들어간다(지금은 microphonePermission: false라 막혀 있음).
// package.json: dependencies에 expo-updates ~58.x(npx expo install이 고르는 범위 안), pnpm-lock.yaml에도 같은 범위.
// .github/workflows/: #164 작업 브랜치(`<접두>/164-...`)에서 main과의 merge-base 대비 변경 없음(CI 변경은 범위 밖).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import YAML from "yaml";

const APP_DIR = join(__dirname, "..", "..");
const REPO_DIR = join(APP_DIR, "..", "..");
const EAS_PATH = join(APP_DIR, "eas.json");
const FLAG = "EXPO_PUBLIC_DEV_EMAIL_LOGIN";
const PROFILES = ["development", "preview", "production"] as const;

type Json = Record<string, unknown>;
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

const appExpo = (): Json => (JSON.parse(read(join(APP_DIR, "app.json"))) as { expo: Json }).expo;
const eas = (): Json => JSON.parse(read(EAS_PATH)) as Json;
const profile = (name: string): Json =>
  ((eas().build as Json | undefined)?.[name] as Json | undefined) ?? {};
const sub = (obj: Json, key: string): Json => (obj[key] as Json | undefined) ?? {};
const pkg = () =>
  JSON.parse(read(join(APP_DIR, "package.json"))) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };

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

const pickerOptions = (): Json => {
  const entry = ((appExpo().plugins as unknown[]) ?? []).find(
    (p) => (Array.isArray(p) ? p[0] : p) === "expo-image-picker",
  );
  return Array.isArray(entry) ? ((entry[1] as Json | undefined) ?? {}) : {};
};

// 이슈 #164 범위 2의 문구. 디자인이 다듬으면 아래 PERMISSION_WORDS로 판정한다.
const ISSUE_TEXT = {
  photosPermission: "프로필 사진과 숙제 영상을 고르려면 사진 보관함 접근이 필요해요.",
  cameraPermission: "숙제 영상을 촬영하려면 카메라 접근이 필요해요.",
  microphonePermission: "숙제 영상을 소리와 함께 촬영하려면 마이크 접근이 필요해요.",
};
const PERMISSION_WORDS: Record<keyof typeof ISSUE_TEXT, string[]> = {
  photosPermission: ["사진", "영상"],
  cameraPermission: ["카메라", "촬영"],
  microphonePermission: ["마이크", "소리"],
};
const INFO_PLIST_KEY: Record<keyof typeof ISSUE_TEXT, string> = {
  photosPermission: "NSPhotoLibraryUsageDescription",
  cameraPermission: "NSCameraUsageDescription",
  microphonePermission: "NSMicrophoneUsageDescription",
};

// ---------------------------------------------------------------------------
// eas.json — 완료 조건 1~4
// ---------------------------------------------------------------------------

describe("#164 eas.json 세 프로필 — NFR-01 (완료 조건 1)", () => {
  it("NFR-01 build 프로필이 development·preview·production 셋이다", () => {
    expect(Object.keys((eas().build as Json | undefined) ?? {}).sort()).toEqual(
      [...PROFILES].sort(),
    );
  });

  it("NFR-01 development 프로필은 #155 그대로다(developmentClient·internal·node·pnpm 네 키, channel 없음)", () => {
    expect(profile("development")).toEqual({
      developmentClient: true,
      distribution: "internal",
      node: "22.23.5",
      pnpm: "10.34.9",
    });
  });

  it("NFR-01 세 프로필의 node가 같고 22대다", () => {
    const nodes = PROFILES.map((p) => profile(p).node);
    expect(nodes).toEqual([nodes[0], nodes[0], nodes[0]]);
    expect(nodes[0]).toMatch(/^22(\.\d+){0,2}$/);
  });

  it("NFR-01 세 프로필의 pnpm이 같고 루트 packageManager와 같다", () => {
    const root = JSON.parse(read(join(REPO_DIR, "package.json"))) as { packageManager: string };
    const pnpms = PROFILES.map((p) => profile(p).pnpm);
    expect(pnpms).toEqual([pnpms[0], pnpms[0], pnpms[0]]);
    expect(root.packageManager).toBe(`pnpm@${String(pnpms[0])}`);
  });

  it('NFR-01 cli.appVersionSource가 "remote"로 남아 있다(빌드 번호는 EAS 원격)', () => {
    expect((eas().cli as Json | undefined)?.appVersionSource).toBe("remote");
  });

  it.each(["preview", "production"])(
    "NFR-01 %s 프로필은 개발용 빌드가 아니다(developmentClient: true 없음)",
    (name) => {
      expect(profile(name).developmentClient).not.toBe(true);
    },
  );
});

describe("#164 eas.json preview 프로필 — NFR-01 (완료 조건 2)", () => {
  it('NFR-01 preview.distribution이 "internal"이다', () => {
    expect(profile("preview").distribution).toBe("internal");
  });

  it('NFR-01 preview.android.buildType이 "apk"다', () => {
    expect(sub(profile("preview"), "android").buildType).toBe("apk");
  });

  it('NFR-01 preview.environment가 "preview"다(EAS 환경 변수, 테스트 프로젝트 값)', () => {
    expect(profile("preview").environment).toBe("preview");
  });
});

describe("#164 eas.json production 프로필 — NFR-01 (완료 조건 3, P1 추천 A 기준)", () => {
  it('NFR-01 production.environment가 "production"이다(운영 프로젝트 값)', () => {
    expect(profile("production").environment).toBe("production");
  });

  it("NFR-01 production.autoIncrement가 true다", () => {
    expect(profile("production").autoIncrement).toBe(true);
  });

  it('NFR-01 production iOS는 스토어 배포다: distribution·ios.distribution이 없거나 "store"', () => {
    const prod = profile("production");
    expect([undefined, "store"]).toContain(prod.distribution);
    expect([undefined, "store"]).toContain(sub(prod, "ios").distribution);
  });

  it('NFR-01 production Android는 EAS 내부 배포 APK다(P1 A): android.distribution "internal", android.buildType "apk"', () => {
    const android = sub(profile("production"), "android");
    expect(android.distribution).toBe("internal");
    expect(android.buildType).toBe("apk");
  });
});

describe("#164 eas.json에 env가 없다 — NFR-01 (완료 조건 4, tech-stack 3.12)", () => {
  it("NFR-01 어떤 프로필·어떤 깊이에도 env 키가 없다", () => {
    expect(allKeys(eas())).not.toContain("env");
  });

  it(`NFR-01 eas.json 글자에 ${FLAG}가 없다`, () => {
    expect(read(EAS_PATH)).not.toContain(FLAG);
  });
});

// ---------------------------------------------------------------------------
// app.json — 완료 조건 5~7
// ---------------------------------------------------------------------------

describe("#164 app.json 수출 규정 — NFR-02 (완료 조건 5)", () => {
  it("NFR-02 expo.ios.config.usesNonExemptEncryption이 false다", () => {
    expect(sub(sub(appExpo(), "ios"), "config").usesNonExemptEncryption).toBe(false);
  });

  it("NFR-02 ios.bundleIdentifier는 com.bbak.vocals 그대로다", () => {
    expect(sub(appExpo(), "ios").bundleIdentifier).toBe("com.bbak.vocals");
  });
});

describe("#164 expo-image-picker 권한 문구 — HW-09 (완료 조건 6)", () => {
  it.each(Object.keys(ISSUE_TEXT) as (keyof typeof ISSUE_TEXT)[])(
    "HW-09 %s가 false가 아니라 비어 있지 않은 문구다",
    (key) => {
      const value = pickerOptions()[key];
      expect(typeof value).toBe("string");
      expect((value as string).trim().length).toBeGreaterThan(0);
    },
  );

  it.each(Object.entries(PERMISSION_WORDS))(
    "HW-09 %s 문구가 쓰임을 말한다(낱말 %j가 들고 '요.'로 끝남, 영어 기본 문구 아님)",
    (key, words) => {
      const value = String(pickerOptions()[key] ?? "");
      for (const w of words) expect(value).toContain(w);
      expect(value).toMatch(/요\.$/);
      expect(value).not.toMatch(/Allow \$\(PRODUCT_NAME\)/);
    },
  );

  it("HW-09 expo-image-picker 플러그인 옵션은 세 문구 키뿐이다", () => {
    expect(Object.keys(pickerOptions()).sort()).toEqual(Object.keys(ISSUE_TEXT).sort());
  });
});

describe("#164 app.json 버전 — NFR-01 (완료 조건 7, T2)", () => {
  it('NFR-01 expo.version이 "0.1.0"이다', () => {
    expect(appExpo().version).toBe("0.1.0");
  });

  it("NFR-01 빌드 번호를 app.json에 두지 않는다(ios.buildNumber·android.versionCode 없음, EAS 원격이 올림)", () => {
    expect(sub(appExpo(), "ios").buildNumber).toBeUndefined();
    expect(sub(appExpo(), "android").versionCode).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// EAS Update — 완료 조건 8 (T1 추천 A 기준)
// ---------------------------------------------------------------------------

describe("#164 EAS Update 설정 — NFR-01 (완료 조건 8, T1 A)", () => {
  const projectId = () =>
    ((appExpo().extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ??
      "") as string;

  it('NFR-01 expo.runtimeVersion이 { policy: "fingerprint" }다', () => {
    expect(appExpo().runtimeVersion).toEqual({ policy: "fingerprint" });
  });

  it("NFR-01 expo.updates.url이 https://u.expo.dev/<extra.eas.projectId>다", () => {
    expect(projectId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(sub(appExpo(), "updates").url).toBe(`https://u.expo.dev/${projectId()}`);
  });

  it('NFR-01 preview.channel이 "preview", production.channel이 "production"이다', () => {
    expect(profile("preview").channel).toBe("preview");
    expect(profile("production").channel).toBe("production");
  });

  it("NFR-01 development 프로필에는 channel이 없다", () => {
    expect(Object.keys(profile("development"))).not.toContain("channel");
  });

  it("NFR-01 dependencies에 expo-updates가 ~58.x로 있고 npx expo install이 고르는 범위(bundledNativeModules) 안이다", () => {
    const v = pkg().dependencies?.["expo-updates"] ?? "";
    expect(v).toMatch(/^~58\.\d+\.\d+$/);
    const bundled = JSON.parse(
      read(require.resolve("expo/bundledNativeModules.json", { paths: [APP_DIR] })),
    ) as Record<string, string>;
    const [vMaj, vMin, vPatch] = v.slice(1).split(".").map(Number);
    const [bMaj, bMin, bPatch] = (bundled["expo-updates"] ?? "")
      .replace(/^[~^]/, "")
      .split(".")
      .map(Number);
    expect({ major: vMaj, minor: vMin }).toEqual({ major: bMaj, minor: bMin });
    expect(vPatch).toBeGreaterThanOrEqual(bPatch as number);
  });

  it("NFR-01 expo-updates는 devDependencies가 아니다(네이티브 빌드에 들어간다)", () => {
    expect(Object.keys(pkg().devDependencies ?? {})).not.toContain("expo-updates");
  });

  it("NFR-01 pnpm-lock.yaml apps/mobile 항목에 같은 범위의 expo-updates가 있다", () => {
    const lock = YAML.parse(read(join(REPO_DIR, "pnpm-lock.yaml"))) as {
      importers: Record<string, { dependencies?: Record<string, { specifier: string }> }>;
    };
    const entry = lock.importers["apps/mobile"]?.dependencies?.["expo-updates"];
    expect(entry?.specifier).toMatch(/^~58\./);
    expect(entry?.specifier).toBe(pkg().dependencies?.["expo-updates"]);
  });
});

// ---------------------------------------------------------------------------
// 설정 플러그인을 돌린 결과(npx expo config --type introspect) — 완료 조건 5~8 보강
// iOS는 Info.plist 사용 목적 문구 없이 카메라·마이크를 쓰면 앱이 종료된다(이슈 #164 iOS 점검 결과).
// ---------------------------------------------------------------------------

describe("#164 Expo가 만드는 네이티브 설정(introspect) — HW-09, NFR-02, NFR-01", () => {
  let introspected: Json | null = null;
  const config = (): Json => {
    if (!introspected) {
      const out = execFileSync(
        join(APP_DIR, "node_modules", ".bin", "expo"),
        ["config", "--json", "--type", "introspect"],
        {
          cwd: APP_DIR,
          encoding: "utf8",
          env: { ...process.env, CI: "1", EXPO_NO_TELEMETRY: "1", EXPO_OFFLINE: "1" },
          stdio: ["ignore", "pipe", "pipe"],
          timeout: 90_000,
        },
      );
      introspected = JSON.parse(out.slice(out.indexOf("{"))) as Json;
    }
    return introspected;
  };
  const infoPlist = () => sub(sub(config(), "ios"), "infoPlist");

  it.each(Object.entries(INFO_PLIST_KEY))(
    "HW-09 iOS Info.plist에 %s 문구(%s)가 app.json 문구 그대로 들어간다",
    (key, plistKey) => {
      const text = pickerOptions()[key];
      expect(typeof text).toBe("string");
      expect(infoPlist()[plistKey]).toBe(text);
    },
    90_000,
  );

  it("NFR-02 iOS Info.plist ITSAppUsesNonExemptEncryption이 false다", () => {
    expect(infoPlist().ITSAppUsesNonExemptEncryption).toBe(false);
  }, 90_000);

  it("NFR-01 iOS Info.plist CFBundleShortVersionString이 0.1.0이다", () => {
    expect(infoPlist().CFBundleShortVersionString).toBe("0.1.0");
  }, 90_000);

  it("HW-09 Android 권한에 RECORD_AUDIO가 들어간다(소리 있는 촬영, microphonePermission이 false면 막힘)", () => {
    const perms = (sub(config(), "android").permissions as string[] | undefined) ?? [];
    expect(perms).toContain("android.permission.RECORD_AUDIO");
  }, 90_000);
});

// ---------------------------------------------------------------------------
// 범위 밖: CI 변경 없음
// ---------------------------------------------------------------------------

// 이 판정은 #164 작업이 CI를 바꾸지 않았는지 보는 것이라 #164 작업 브랜치에서만 뜻이 있다(#190, QA).
// #164 merge 뒤 다른 PR의 CI 변경은 CLAUDE.md 승인 항목(CI 설정 변경)이고 `.github/`가 하네스 경로라
// harness 라벨 검사(scripts/check-harness-change.ts, CI "Harness change label" 단계)가 따로 지킨다.
// 브랜치: CI(pull_request)는 GITHUB_HEAD_REF, 로컬은 현재 브랜치. 알 수 없으면(detached 등) 판정한다(모르면 강제).
const headBranch = (): string | null => {
  const ref = process.env.GITHUB_HEAD_REF?.trim();
  if (ref) return ref;
  const local = tryGit(["rev-parse", "--abbrev-ref", "HEAD"])?.trim();
  return local && local !== "HEAD" ? local : null;
};
const ISSUE_BRANCH = /^[a-z]+\/164-/;
const branch = headBranch();
const onIssueBranch = branch === null || ISSUE_BRANCH.test(branch);

describe("#164 GitHub Actions 변경 없음 — NFR-01 (만들지 않는 것)", () => {
  (onIssueBranch ? it : it.skip)(
    "NFR-01 #164 작업 브랜치에서 .github/workflows/가 origin/main과의 merge-base 대비 바뀌지 않았다(작업 트리 포함)",
    () => {
      const base = tryGit(["merge-base", "origin/main", "HEAD"])?.trim();
      if (!base) {
        console.warn("#164: origin/main이 없어 workflows 비교를 건너뜀");
        return;
      }
      expect(git(["diff", "--name-only", base, "--", ".github/workflows"]).trim()).toBe("");
      expect(git(["ls-files", "--others", "--exclude-standard", ".github/workflows"]).trim()).toBe(
        "",
      );
    },
  );

  it("NFR-01 eas.json이 apps/mobile에 있다(루트 아님)", () => {
    expect(existsSync(EAS_PATH)).toBe(true);
    expect(existsSync(join(REPO_DIR, "eas.json"))).toBe(false);
  });
});

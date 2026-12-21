/// <reference types="node" />
// #158 [chore] google-services.json 연결과 eas init 값 반영(#155 후속) — 인수 테스트(QA), 설정 파일을 읽어 판정하는 검사.
// 근거: 이슈 #158 완료 조건 1·3·4(2·5는 155-dev-build.test.ts의 바뀐 검사, 6 `pnpm check`는 판정 때 직접 실행),
//   docs/decisions.md 2026-12-21 #155 결정 5(google-services.json은 공개 식별자라 커밋, 들어오면 googleServicesFile 연결),
//   docs/tech-stack.md 3.9 "개발용 빌드". PRD NFR-01, NOTI-01.
// 비밀값 주의: 이 파일은 google-services.json의 값(키·id)을 적거나 출력하지 않는다. 실패 메시지에도 키 이름·경로만 나온다.
//
// 개발에게 드리는 계약. 다르게 하려면 `[질문] 받는 역할: QA`
//   - apps/mobile/app.json expo.android.googleServicesFile = "./google-services.json"
//   - apps/mobile/google-services.json은 git이 추적하고, client는 하나, 그 package_name은 com.bbak.vocals.
//     서비스 계정 키 표식(private_key·client_email·"type": "service_account"·PRIVATE KEY 블록)이 없다.
//   - `npx expo config --json --type public`에 extra.eas.projectId(app.json과 같은 uuid)와
//     android.googleServicesFile("./google-services.json")이 보인다.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const APP_DIR = join(__dirname, "..", "..");
const REPO_DIR = join(APP_DIR, "..", "..");
const BUNDLE_ID = "com.bbak.vocals";
const GS_PATH = join(APP_DIR, "google-services.json");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Json = Record<string, unknown>;
const read = (path: string) => readFileSync(path, "utf8");
const git = (args: string[]) =>
  execFileSync("git", args, { cwd: REPO_DIR, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const appExpo = (): Json => (JSON.parse(read(join(APP_DIR, "app.json"))) as { expo: Json }).expo;

type GoogleServices = {
  project_info?: Json;
  client?: { client_info?: { android_client_info?: { package_name?: unknown } } }[];
};
const googleServices = (): GoogleServices => {
  if (!existsSync(GS_PATH)) throw new Error("apps/mobile/google-services.json이 없다");
  return JSON.parse(read(GS_PATH)) as GoogleServices;
};

/** 값 안의 모든 객체 키(깊이 무관) — 값은 모으지 않는다 */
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

describe("#158 app.json android.googleServicesFile — NOTI-01 (완료 조건 1)", () => {
  it('NOTI-01 expo.android.googleServicesFile이 "./google-services.json"이다', () => {
    expect(((appExpo().android as Json | undefined) ?? {}).googleServicesFile).toBe(
      "./google-services.json",
    );
  });

  it("NOTI-01 apps/mobile/google-services.json이 있고 git이 추적한다", () => {
    expect(existsSync(GS_PATH)).toBe(true);
    expect(git(["ls-files", "apps/mobile/google-services.json"]).trim()).toBe(
      "apps/mobile/google-services.json",
    );
  });
});

describe("#158 google-services.json 내용 — NOTI-01 (완료 조건 3)", () => {
  it("NOTI-01 JSON으로 읽히고 project_info가 있다(Firebase Android 설정 파일 모양)", () => {
    expect(() => googleServices()).not.toThrow();
    expect(typeof googleServices().project_info).toBe("object");
  });

  it("NOTI-01 client가 하나이고 그 package_name이 com.bbak.vocals다", () => {
    const names = (googleServices().client ?? []).map(
      (c) => c.client_info?.android_client_info?.package_name,
    );
    expect(names).toEqual([BUNDLE_ID]);
  });

  it.each(["private_key", "private_key_id", "client_email"])(
    "NOTI-01 어떤 깊이에도 서비스 계정 키 표식 %s 키가 없다",
    (key) => {
      expect(allKeys(googleServices())).not.toContain(key);
    },
  );

  it('NOTI-01 파일 글자에 "service_account"·PRIVATE KEY 블록이 없다', () => {
    const text = read(GS_PATH);
    // toMatch 실패 메시지가 파일 전체를 찍지 않도록 boolean으로 본다
    expect(/"type"\s*:\s*"service_account"/.test(text)).toBe(false);
    expect(/BEGIN [A-Z ]*PRIVATE KEY/.test(text)).toBe(false);
  });
});

describe("#158 Expo가 해석한 공개 설정 — NFR-01 (완료 조건 4)", () => {
  it("NFR-01 npx expo config --type public에 extra.eas.projectId(app.json과 같은 uuid)와 android.googleServicesFile이 보인다", () => {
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
    const projectId = (config.extra as { eas?: { projectId?: unknown } } | undefined)?.eas
      ?.projectId;
    const appProjectId = (appExpo().extra as { eas?: { projectId?: unknown } } | undefined)?.eas
      ?.projectId;
    expect(projectId).toMatch(UUID);
    expect(projectId).toBe(appProjectId);
    expect(config.owner).toBe(appExpo().owner);
    expect((config.android as Json | undefined)?.googleServicesFile).toBe("./google-services.json");
  }, 60_000);
});

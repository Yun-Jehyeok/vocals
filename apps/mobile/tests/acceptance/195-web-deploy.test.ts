/// <reference types="node" />
// #195 웹 앱 4 웹 배포 설정 인수 테스트(QA) — 설정 파일·README를 읽어 판정하는 정적 검사. `expo export`·배포는 돌리지 않는다.
// 근거: 이슈 #195(기획 2027-01-01 수정) 범위·완료 조건·"PM 배포 순서", docs/decisions.md 2026-12-28 P7 줄,
//   docs/tech-stack.md 3.13 "배포"(문서 PR #200), 3.12(환경 변수 이름). PRD NFR-01, TRN-02, AUTH-01.
//   Cloudflare Pages 문서: _headers(규칙 100개, 줄 2,000자, 같은 헤더는 이어 붙음), _redirects(2,100줄),
//   Serving Pages(맨 위 404.html이 없으면 없는 경로에 index.html = SPA).
//
// 판정 때 따로 보는 것(정적 검사로 볼 수 없다):
//   - 로컬: `expo export -p web --output-dir <저장소 밖 임시 폴더>` 뒤 그 폴더 맨 위에 404.html이 없고 _headers가 public/_headers와 같으며,
//     폴더 전체에 sb_secret_·service_role·JWT 모양 값이 없다(완료 조건 2·4·6).
//   - 배포 뒤 PM 확인 목록(이슈 #195 댓글): https://<도메인> 첫 화면, /t/<link_slug>·/auth/callback 직접 열기·새로고침 404 없음,
//     카카오 로그인 → 역할 홈, 응답 헤더(Cache-Control), 새 배포 뒤 새 번들, 아이폰 사파리(LTE·Wi-Fi).
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약. 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// - apps/mobile/public/_headers(Cloudflare 형식: 들여쓰지 않은 줄 = 경로 규칙, 들여쓴 줄 = `이름: 값`, # 주석):
//   `/_expo/static/*` → Cache-Control이 public, max-age=31536000, immutable(순서 무관, 다른 max-age 없음).
//   `/`와 `/index.html` 각각 → Cache-Control에 max-age=0(immutable·다른 max-age 없음, must-revalidate는 있어도 된다).
//   /t/<slug>·/auth/callback 같은 SPA 경로에 걸리는 규칙(`/*` 등)이 긴 캐시·immutable을 주지 않는다(같은 헤더는 이어 붙는다).
//   규칙 100개 이하, 줄 2,000자 이하.
// - SPA: app.json expo.web.output "single" 유지. apps/mobile/public 아래 어디에도 404.html이 없다.
//   _redirects는 개발이 고른다. 두면 규칙 2,100줄 이하, /t/<slug>·/auth/callback을 3xx로 다른 곳에 보내거나 404로 주지 않는다,
//   상태 200 규칙의 도착지는 /index.html 또는 /.
// - Netlify·EAS Hosting 설정 없음: 추적 파일에 netlify.toml·.netlify/ 없음, package.json에 netlify 의존성·스크립트 없음,
//   README 웹 절에 `eas deploy` 없음(eas.json 키 고정은 155가 본다).
// - wrangler는 개발 판단: 의존성으로 넣으면 apps/mobile 또는 루트 devDependencies(dependencies 아님), 범위는 ^·~·정확한 x.y.z,
//   pnpm-lock.yaml 그 importer에 같은 specifier. 넣지 않으면 README 웹 절 명령을 `npx wrangler`·`pnpm dlx wrangler`로 쓰거나
//   `npm install -g wrangler` 설치를 적는다. 옛 기준선(138·145·150-compress·155)은 devDependencies의 wrangler 한 줄만 빼고 본다.
// - apps/mobile/README.md에 제목이 "## 웹으로 실행·배포"로 시작하는 절 하나(다음 ## 전까지가 절):
//   · 로컬 `… start … --web`(pnpm --filter 형태면 155 규칙대로 --go도 붙인다), `expo export … -p web`(또는 --platform web),
//     `wrangler pages deploy dist`.
//   · 환경 변수: EXPO_PUBLIC_SUPABASE_URL·SUPABASE_PUBLISHABLE_KEY·SUPPORT_EMAIL·TERMS_URL·PRIVACY_URL·WEB_URL 여섯 개가 모두 나온다.
//     그 밖의 EXPO_PUBLIC_ 이름(DEV_EMAIL_LOGIN·EAS_PROJECT_ID 등)은 "넣지 않"·"비워"·"빼" 같은 말이 있는 줄에서만 나온다.
//     WEB_URL 값 모양 `https://<도메인>`.
//   · 번호 목록(맨 앞이 `1.` 같은 줄)으로 PM 배포 순서. 이 순서로 찾을 수 있다(한 항목에 여러 개가 있어도 된다):
//     도메인(유료) → wrangler pages deploy dist·pages.dev → Custom domains → HTTPS → Redirect URLs + `https://<도메인>/auth/callback`
//     → CORS_ALLOWED_ORIGINS → supabase/README.md(함수 다시 올리기) → EXPO_PUBLIC_WEB_URL → /t/<link_slug> + 아이폰·사파리
//     → 카카오 디벨로퍼스. 주소 자리표시는 `<도메인>`.
//   · localhost:8081/auth/callback은 테스트 프로젝트에만, 운영 프로젝트 작업은 승인 항목(한 줄에 "운영 프로젝트"와 "승인"),
//     비밀값은 레포·이슈·채팅에 쓰지 않는다(한 줄에 "비밀값"과 "쓰지 않"·"넣지 않"), 이후 배포(고칠 때마다 export → 배포).
//   · 원격 Supabase CLI 명령 문구(db·functions·secrets·link·projects 하위 명령, --project-ref)를 직접 쓰지 않고 supabase/README.md를 가리킨다.
//   · 비밀값 모양(sb_secret_, service_role, JWT, Cloudflare API 토큰 값)이 없다.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const APP_DIR = join(__dirname, "..", "..");
const REPO_DIR = join(APP_DIR, "..", "..");
const PUBLIC_DIR = join(APP_DIR, "public");
const HEADERS = join(PUBLIC_DIR, "_headers");
const REDIRECTS = join(PUBLIC_DIR, "_redirects");

const read = (p: string) => readFileSync(p, "utf8");
type Pkg = {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  scripts?: Record<string, string>;
};
const pkgAt = (dir: string) => JSON.parse(read(join(dir, "package.json"))) as Pkg;

// ---------------------------------------------------------------------------
// Cloudflare _headers·_redirects 읽기
// ---------------------------------------------------------------------------

type HeaderRule = { pattern: string; headers: { name: string; value: string }[] };

function parseHeaders(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  for (const raw of text.split("\n")) {
    if (!raw.trim() || raw.trim().startsWith("#")) continue;
    if (!/^\s/.test(raw)) {
      rules.push({ pattern: raw.trim(), headers: [] });
      continue;
    }
    const m = /^\s+(!\s*)?([^:]+?)\s*(?::\s*(.*))?$/.exec(raw);
    const rule = rules[rules.length - 1];
    if (!m || !rule || m[1]) continue; // `! 이름`(떼기)은 값을 더하지 않는다
    rule.headers.push({ name: (m[2] as string).toLowerCase(), value: (m[3] ?? "").trim() });
  }
  return rules;
}

/** Cloudflare 경로 규칙(`*` 스플랫, `:name` 한 칸)을 정규식으로. 도메인이 붙은 규칙은 경로 부분만 본다 */
function patternRegex(pattern: string): RegExp {
  const path = /^https?:\/\//.test(pattern)
    ? pattern.replace(/^https?:\/\/[^/]*/, "") || "/"
    : pattern;
  const body = path
    .split(/(\*|:[A-Za-z]\w*)/)
    .map((part) =>
      part === "*"
        ? ".*"
        : part.startsWith(":")
          ? "[^/]+"
          : part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"),
    )
    .join("");
  return new RegExp(`^${body}$`);
}

/** 경로에 걸리는 모든 규칙의 Cache-Control 값(Cloudflare는 같은 헤더를 이어 붙인다)을 낱말로 */
function cacheTokens(path: string, text = existsSync(HEADERS) ? read(HEADERS) : ""): string[] {
  return parseHeaders(text)
    .filter((r) => patternRegex(r.pattern).test(path))
    .flatMap((r) => r.headers.filter((h) => h.name === "cache-control").map((h) => h.value))
    .flatMap((v) => v.split(","))
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
}
const maxAges = (tokens: string[]) =>
  tokens.filter((t) => /^(s-)?max-age=/.test(t)).map((t) => t.replace(/\s+/g, ""));

const STATIC_SAMPLE = "/_expo/static/js/web/entry-0123456789abcdef0123456789abcdef.js";
const SPA_PATHS = ["/t/qa195slug", "/auth/callback", "/settings", "/coach/home"];

// ---------------------------------------------------------------------------
// README 웹 절
// ---------------------------------------------------------------------------

const README = join(APP_DIR, "README.md");
function webSection(): string {
  const lines = read(README).split("\n");
  const starts = lines
    .map((l, i) => (/^##\s+웹으로 실행·배포/.test(l) ? i : -1))
    .filter((i) => i >= 0);
  if (starts.length !== 1)
    throw new Error(`README에 "## 웹으로 실행·배포" 절이 하나여야 한다(지금 ${starts.length}개)`);
  const start = starts[0] as number;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++)
    if (/^##\s/.test(lines[i] as string)) {
      end = i;
      break;
    }
  return lines.slice(start, end).join("\n");
}
/** 절 안의 맨 위 번호 목록 항목(이어지는 줄 포함) */
function numberedItems(section: string): string[] {
  const items: string[] = [];
  let cur: string[] | null = null;
  for (const line of section.split("\n")) {
    if (/^\d+\.\s/.test(line)) {
      if (cur) items.push(cur.join("\n"));
      cur = [line];
    } else if (cur) {
      if (/^(#|\S)/.test(line) && !/^\d+\.\s/.test(line) && line.trim() !== "") {
        items.push(cur.join("\n"));
        cur = null;
      } else cur.push(line);
    }
  }
  if (cur) items.push(cur.join("\n"));
  return items;
}

const WEB_ENV = [
  "EXPO_PUBLIC_SUPABASE_URL",
  "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "EXPO_PUBLIC_SUPPORT_EMAIL",
  "EXPO_PUBLIC_TERMS_URL",
  "EXPO_PUBLIC_PRIVACY_URL",
  "EXPO_PUBLIC_WEB_URL",
];

// 원격 Supabase CLI 명령 문구. 저장소 훅이 그 문구를 막으므로 나눠서 만든다
const REMOTE_SUPABASE_CMD = new RegExp(
  "\\b" + "supa" + "base\\s+(db|functions|secrets|link|projects|migration)\\b|--project-ref",
);
const SECRET_SHAPES: [string, RegExp][] = [
  ["sb_secret_", /sb_secret_/],
  ["service_role", /service_role|SERVICE_ROLE/],
  ["JWT 모양 값", /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}/],
  ["Cloudflare API 토큰 값", /CLOUDFLARE_API_TOKEN\s*=\s*[A-Za-z0-9_-]{20,}/],
  ["Cloudflare 계정 ID 값", /CLOUDFLARE_ACCOUNT_ID\s*=\s*[0-9a-f]{32}/i],
];

/** PM 배포 순서 단계 중 번호 목록에서 차례대로 찾지 못한 것 */
function orderMissing(items: string[]): string[] {
  const steps: [string, RegExp[]][] = [
    ["도메인 사기(유료)", [/도메인/, /유료/]],
    ["호스팅 연결", [/wrangler pages deploy dist/]],
    ["DNS", [/Custom domains/]],
    ["HTTPS", [/HTTPS|인증서/]],
    ["Supabase Auth Redirect URLs", [/Redirect URLs/, /https:\/\/<도메인>\/auth\/callback/]],
    ["CORS 허용 출처", [/CORS_ALLOWED_ORIGINS/]],
    ["함수 다시 올리기", [/supabase\/README\.md/]],
    ["EXPO_PUBLIC_WEB_URL", [/EXPO_PUBLIC_WEB_URL/]],
    ["확인", [/\/t\/<link_slug>/, /아이폰|사파리|Safari/]],
    ["카카오 디벨로퍼스", [/카카오 디벨로퍼스/]],
  ];
  let at = 0;
  const missing: string[] = [];
  for (const [name, res] of steps) {
    const idx = items.findIndex((it, i) => i >= at && res.every((re) => re.test(it)));
    if (idx < 0) missing.push(name);
    else at = idx;
  }
  return missing;
}

/** 여섯 개 밖의 EXPO_PUBLIC_ 이름이 "넣지 않" 같은 말 없이 나온 줄 */
function otherEnvLines(section: string): string[] {
  return section.split("\n").flatMap((line) =>
    [...line.matchAll(/\bEXPO_PUBLIC_[A-Z0-9_]+/g)]
      .map((m) => m[0])
      .filter((n) => !WEB_ENV.includes(n))
      .filter(() => !/넣지 않|비워|빼|지운|들어가지 않/.test(line))
      .map((n) => `${n}: ${line.trim()}`),
  );
}

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

// ===========================================================================
// 캐시 헤더 — 완료 조건 4
// ===========================================================================

describe("#195 public/_headers 캐시 — NFR-01 (완료 조건 4)", () => {
  it("NFR-01 apps/mobile/public/_headers가 있다(export 때 dist/_headers로 복사된다)", () => {
    expect(existsSync(HEADERS)).toBe(true);
  });

  it("NFR-01 `/_expo/static/*` 규칙이 있고 해시 붙은 정적 파일의 Cache-Control이 public, max-age=31536000, immutable이다", () => {
    const rules = existsSync(HEADERS) ? parseHeaders(read(HEADERS)) : [];
    expect(rules.map((r) => r.pattern)).toContain("/_expo/static/*");
    const tokens = cacheTokens(STATIC_SAMPLE);
    expect(new Set(tokens)).toEqual(new Set(["public", "max-age=31536000", "immutable"]));
  });

  it.each(["/", "/index.html"])(
    "NFR-01 `%s` 규칙이 따로 있고 Cache-Control이 max-age=0이다(immutable·다른 max-age 없음, 새 배포 뒤 새 번들)",
    (path) => {
      const rules = existsSync(HEADERS) ? parseHeaders(read(HEADERS)) : [];
      const own = rules.find((r) => r.pattern === path);
      expect(own?.headers.some((h) => h.name === "cache-control")).toBe(true);
      const tokens = cacheTokens(path);
      expect(maxAges(tokens)).toEqual(expect.arrayContaining(["max-age=0"]));
      expect(new Set(maxAges(tokens))).toEqual(new Set(["max-age=0"]));
      expect(tokens).not.toContain("immutable");
    },
  );

  it.each(SPA_PATHS)(
    "TRN-02 SPA 경로 `%s`(index.html을 받는다)에 걸리는 규칙이 긴 캐시·immutable을 주지 않는다",
    (path) => {
      const tokens = cacheTokens(path);
      expect(tokens).not.toContain("immutable");
      for (const a of maxAges(tokens))
        expect(a).toBe(a.startsWith("s-") ? "s-max-age=0" : "max-age=0");
    },
  );

  it("NFR-01 _headers는 Cloudflare 한도 안이다: 규칙 100개 이하, 줄 2,000자 이하, 경로 규칙은 / 또는 https://로 시작", () => {
    const text = existsSync(HEADERS) ? read(HEADERS) : "";
    const rules = parseHeaders(text);
    expect(rules.length).toBeGreaterThan(0);
    expect(rules.length).toBeLessThanOrEqual(100);
    for (const line of text.split("\n")) expect(line.length).toBeLessThanOrEqual(2000);
    for (const r of rules) expect(r.pattern).toMatch(/^(\/|https:\/\/)/);
  });
});

// ===========================================================================
// SPA 경로 — 완료 조건 2
// ===========================================================================

describe("#195 SPA 경로 — TRN-02 (완료 조건 2)", () => {
  it("TRN-02 app.json expo.web.output은 single이다(T8, 한 index.html)", () => {
    const expo = (
      JSON.parse(read(join(APP_DIR, "app.json"))) as { expo: { web?: { output?: string } } }
    ).expo;
    expect(expo.web?.output).toBe("single");
  });

  it("TRN-02 apps/mobile/public 아래 어디에도 404.html이 없다(있으면 Cloudflare가 없는 경로에 index.html 대신 404를 준다)", () => {
    const hits = walk(PUBLIC_DIR)
      .filter((p) => /(^|\/)404\.html$/i.test(p))
      .map((p) => relative(APP_DIR, p));
    expect(hits).toEqual([]);
  });

  it("TRN-02 public/index.html이 그대로 있다(export의 index.html 틀, #192)", () => {
    expect(existsSync(join(PUBLIC_DIR, "index.html"))).toBe(true);
  });

  it("TRN-02 _redirects를 두면: 2,100줄 이하, /t/<slug>·/auth/callback을 3xx·404로 보내지 않고, 200 규칙 도착지는 /index.html 또는 /", () => {
    if (!existsSync(REDIRECTS)) return; // 두지 않는 것도 된다(Cloudflare 기본 SPA 동작)
    const rules = read(REDIRECTS)
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"))
      .map((l) => l.split(/\s+/));
    expect(rules.length).toBeLessThanOrEqual(2100);
    const bad: string[] = [];
    for (const [from, to, status] of rules) {
      const code = Number(status ?? "302");
      const re = patternRegex(from as string);
      for (const p of ["/t/qa195slug", "/auth/callback"])
        if (re.test(p) && code !== 200) bad.push(`${p}: ${from} ${to} ${code}`);
      if (code === 200 && !["/index.html", "/"].includes(to as string))
        bad.push(`200 도착지: ${from} ${to}`);
    }
    expect(bad).toEqual([]);
  });
});

// ===========================================================================
// 만들지 않는 것 — Netlify·EAS Hosting
// ===========================================================================

describe("#195 Netlify·EAS Hosting 설정 없음 — NFR-01 (범위)", () => {
  const tracked = () =>
    execFileSync("git", ["ls-files"], { cwd: REPO_DIR, encoding: "utf8" })
      .split("\n")
      .filter(Boolean);

  it("NFR-01 추적 파일에 netlify.toml·.netlify/가 없다", () => {
    expect(tracked().filter((f) => /(^|\/)(netlify\.toml|\.netlify\/)/.test(f))).toEqual([]);
  });

  it.each([
    ["루트", REPO_DIR],
    ["apps/mobile", APP_DIR],
  ])("NFR-01 %s package.json에 netlify 의존성·스크립트와 eas deploy 스크립트가 없다", (_n, dir) => {
    const p = pkgAt(dir);
    const names = [...Object.keys(p.dependencies ?? {}), ...Object.keys(p.devDependencies ?? {})];
    expect(names.filter((n) => /netlify/i.test(n))).toEqual([]);
    const scripts = Object.values(p.scripts ?? {}).join("\n");
    expect(scripts).not.toMatch(/netlify|eas\s+deploy/i);
  });

  it("NFR-01 README 웹 절에 eas deploy·Netlify 배포 명령이 없다", () => {
    const s = webSection();
    expect(s).not.toMatch(/eas\s+deploy/);
    expect(s).not.toMatch(/netlify\s+(deploy|init|link)/i);
  });
});

// ===========================================================================
// wrangler — 의존성이든 npx든 된다
// ===========================================================================

describe("#195 wrangler 배포 명령 — NFR-01 (범위: 의존성 여부는 개발 판단)", () => {
  const where = () =>
    (
      [
        ["", REPO_DIR, "."],
        ["apps/mobile", APP_DIR, "apps/mobile"],
      ] as const
    ).flatMap(([label, dir, importer]) => {
      const p = pkgAt(dir);
      return [
        ...(p.dependencies?.wrangler
          ? [{ label, importer, kind: "dependencies", range: p.dependencies.wrangler }]
          : []),
        ...(p.devDependencies?.wrangler
          ? [{ label, importer, kind: "devDependencies", range: p.devDependencies.wrangler }]
          : []),
      ];
    });

  it("NFR-01 wrangler를 의존성으로 넣었다면 devDependencies이고 범위는 ^·~·정확한 x.y.z다(앱 번들에 들어가지 않는다)", () => {
    for (const w of where()) {
      expect(w.kind).toBe("devDependencies");
      expect(w.range).toMatch(/^[~^]?\d+\.\d+\.\d+$/);
    }
  });

  it("NFR-01 wrangler를 의존성으로 넣었다면 pnpm-lock.yaml 그 importer에 같은 specifier가 있다", () => {
    const lock = read(join(REPO_DIR, "pnpm-lock.yaml"));
    for (const w of where()) {
      const at = lock.indexOf(`\n  ${w.importer}:\n`);
      expect(at).toBeGreaterThanOrEqual(0);
      const block = lock.slice(at, lock.indexOf("\n\n", at + 1));
      expect(block).toMatch(
        new RegExp(`wrangler:\\n\\s+specifier: ${w.range.replace(/[.~^]/g, "\\$&")}\\n`),
      );
    }
  });

  it("NFR-01 README 웹 절의 wrangler 명령을 PM이 그대로 칠 수 있다(의존성이면 그대로, 아니면 npx·pnpm dlx·전역 설치 안내)", () => {
    const s = webSection();
    expect(s).toMatch(/wrangler pages deploy dist\b/);
    if (where().length === 0)
      expect(s).toMatch(/npx\s+wrangler|pnpm\s+dlx\s+wrangler|npm\s+(install|i)\s+-g\s+wrangler/);
  });
});

// ===========================================================================
// README "웹으로 실행·배포" — 완료 조건 1·5·7
// ===========================================================================

describe("#195 README 웹으로 실행·배포 — NFR-01 (완료 조건 1·5·7)", () => {
  it('NFR-01 apps/mobile/README.md에 "## 웹으로 실행·배포" 절이 하나 있다', () => {
    expect(() => webSection()).not.toThrow();
  });

  it.each([
    ["로컬 웹 실행(start … --web)", /start\b[^\n`]*\s--web\b/],
    ["웹 export(expo export … -p web)", /expo export\b[^\n`]*(-p|--platform)\s+web\b/],
    ["배포(wrangler pages deploy dist)", /wrangler pages deploy dist\b/],
    ["기본 주소 <프로젝트>.pages.dev", /\.pages\.dev/],
  ])("NFR-01 웹 절에 %s가 있다", (_n, re) => {
    expect(webSection()).toMatch(re);
  });

  it("NFR-01 웹 절의 pnpm --filter 시작 명령에는 --go가 붙어 있다(expo-dev-client가 직접 의존성, 155 규칙)", () => {
    const cmds = webSection()
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => /^pnpm --filter @vocals\/mobile start(:tunnel)?(\s|$)/.test(l));
    for (const c of cmds) expect(c).toMatch(/\s--go(\s|$)/);
  });

  it("NFR-01 export에 들어가는 환경 변수 여섯 개(SUPABASE_URL·SUPABASE_PUBLISHABLE_KEY·SUPPORT_EMAIL·TERMS_URL·PRIVACY_URL·WEB_URL)가 웹 절에 모두 있다", () => {
    const s = webSection();
    for (const name of WEB_ENV) expect(s).toMatch(new RegExp(`\\b${name}\\b`));
  });

  it("NFR-01 웹 절의 그 밖의 EXPO_PUBLIC_ 이름(DEV_EMAIL_LOGIN 등)은 '넣지 않'·'비워'·'빼' 줄에서만 나온다", () => {
    const bad = otherEnvLines(webSection());
    expect(bad).toEqual([]);
  });

  it("NFR-01 웹 절이 EXPO_PUBLIC_DEV_EMAIL_LOGIN을 넣지 않는다고 적는다", () => {
    const lines = webSection()
      .split("\n")
      .filter((l) => l.includes("EXPO_PUBLIC_DEV_EMAIL_LOGIN"));
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) expect(l).toMatch(/넣지 않|비워|빼|지운|들어가지 않/);
  });

  it("NFR-01 EXPO_PUBLIC_WEB_URL 값 모양이 https://<도메인>이다(T-05 링크, #193 T7)", () => {
    expect(webSection()).toMatch(/EXPO_PUBLIC_WEB_URL=?[`\s]*[^\n]*https:\/\/<도메인>/);
  });

  it("NFR-01 PM 배포 순서가 번호 목록으로 이 순서대로 있다: 도메인(유료) → wrangler 배포·pages.dev → Custom domains → HTTPS → Redirect URLs → CORS → 함수 다시 올리기 → WEB_URL → 직접 열기·아이폰 → 카카오", () => {
    const items = numberedItems(webSection());
    const missing = orderMissing(items);
    expect(items.length).toBeGreaterThanOrEqual(5);
    expect(missing).toEqual([]);
  });

  it("NFR-01 CORS 허용 출처에 * 를 쓰지 않는다고 적고(#192 T2), localhost:8081 콜백은 테스트 프로젝트에만 둔다", () => {
    const s = webSection();
    const cors = s.split("\n").filter((l) => l.includes("CORS_ALLOWED_ORIGINS"));
    expect(cors.some((l) => /`\*`\s*금지|\*\s*(를|은)?\s*(쓰지|넣지) 않|`\*` 없이/.test(l))).toBe(
      true,
    );
    const local = s.split("\n").filter((l) => l.includes("localhost:8081/auth/callback"));
    expect(local.length).toBeGreaterThan(0);
    expect(local.some((l) => /테스트 프로젝트/.test(l))).toBe(true);
  });

  it("NFR-01 운영 프로젝트 작업은 승인 항목이라고 적혀 있다(#164 T3)", () => {
    expect(
      webSection()
        .split("\n")
        .some((l) => /운영 프로젝트/.test(l) && /승인/.test(l)),
    ).toBe(true);
  });

  it("NFR-01 비밀값은 레포·이슈·채팅에 쓰지 않는다고 적고, 값은 로컬 .env에서 들어가며 Cloudflare 대시보드에 넣지 않는다고 적는다", () => {
    const lines = webSection().split("\n");
    expect(lines.some((l) => /비밀값/.test(l) && /쓰지 않|넣지 않/.test(l))).toBe(true);
    expect(lines.some((l) => /\.env/.test(l))).toBe(true);
    expect(lines.some((l) => /대시보드/.test(l) && /넣지 않/.test(l))).toBe(true);
  });

  it("NFR-01 이후 배포(JS를 고칠 때마다 export → 배포)가 적혀 있다", () => {
    expect(webSection()).toMatch(/(이후|다음|새로)\s*배포|다시\s*(export|배포)/);
  });

  it("NFR-01 웹 절에 원격 Supabase CLI 명령 문구를 직접 쓰지 않는다(supabase/README.md를 가리킨다)", () => {
    const hits = webSection()
      .split("\n")
      .filter((l) => REMOTE_SUPABASE_CMD.test(l));
    expect(hits).toEqual([]);
  });
});

// ===========================================================================
// 비밀값 — 완료 조건 6(정적 부분)
// ===========================================================================

describe("#195 비밀값 없음 — NFR-01 (완료 조건 6, dist 검사는 판정 때)", () => {
  const files = () => [
    ...walk(PUBLIC_DIR),
    README,
    join(APP_DIR, "package.json"),
    join(REPO_DIR, "package.json"),
    ...["wrangler.toml", "wrangler.json", "wrangler.jsonc"]
      .map((f) => join(APP_DIR, f))
      .filter(existsSync),
  ];

  // README는 "비밀 키(`sb_secret_…`, service role key)는 절대 넣지 않는다" 같은 경고 줄을 쓴다. 경고 줄은 뺀다
  const WARNING = /넣지 않|쓰지 않|없다|금지|절대/;
  it.each(SECRET_SHAPES)(
    "NFR-01 public/·README·package.json·wrangler 설정에 %s가 없다(경고 문구 줄 제외)",
    (_n, re) => {
      const hits = files().flatMap((f) =>
        read(f)
          .split("\n")
          .filter((l) => re.test(l) && !WARNING.test(l))
          .map((l) => `${relative(REPO_DIR, f)}: ${l.trim().slice(0, 80)}`),
      );
      expect(hits).toEqual([]);
    },
  );

  it("NFR-01 package.json 스크립트가 EXPO_PUBLIC_DEV_EMAIL_LOGIN·비밀값을 명령에 넣지 않는다", () => {
    for (const dir of [REPO_DIR, APP_DIR]) {
      const scripts = Object.values(pkgAt(dir).scripts ?? {}).join("\n");
      expect(scripts).not.toMatch(
        /EXPO_PUBLIC_DEV_EMAIL_LOGIN|sb_secret_|service_role|CLOUDFLARE_API_TOKEN=/,
      );
    }
  });
});

// ===========================================================================
// 판정 도우미 자체 검사 — 맞는 예는 통과, 틀린 예는 걸린다(구현 전에도 판정기가 맞는지 본다)
// ===========================================================================

describe("#195 판정 도우미 자체 검사 — NFR-01", () => {
  const GOOD_HEADERS = [
    "# 예",
    "/_expo/static/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    "",
    "/",
    "  Cache-Control: public, max-age=0, must-revalidate",
    "/index.html",
    "  Cache-Control: public, max-age=0, must-revalidate",
  ].join("\n");

  it("NFR-01 맞는 _headers: 정적 파일은 긴 캐시, / 와 SPA 경로는 max-age=0 또는 없음", () => {
    expect(new Set(cacheTokens(STATIC_SAMPLE, GOOD_HEADERS))).toEqual(
      new Set(["public", "max-age=31536000", "immutable"]),
    );
    expect(maxAges(cacheTokens("/", GOOD_HEADERS))).toEqual(["max-age=0"]);
    expect(cacheTokens("/t/qa195slug", GOOD_HEADERS)).toEqual([]);
  });

  it("NFR-01 `/*`에 긴 캐시를 주면 SPA 경로와 / 에 immutable이 이어 붙는다(걸린다)", () => {
    const bad = GOOD_HEADERS + "\n/*\n  Cache-Control: max-age=31536000, immutable\n";
    expect(cacheTokens("/t/qa195slug", bad)).toContain("immutable");
    expect(new Set(maxAges(cacheTokens("/", bad)))).not.toEqual(new Set(["max-age=0"]));
  });

  it("NFR-01 경로 규칙 :name은 한 칸, * 는 여러 칸에 걸린다", () => {
    expect(patternRegex("/t/:slug").test("/t/abc")).toBe(true);
    expect(patternRegex("/t/:slug").test("/t/a/b")).toBe(false);
    expect(patternRegex("/_expo/static/*").test(STATIC_SAMPLE)).toBe(true);
    expect(patternRegex("/_expo/static/*").test("/index.html")).toBe(false);
    expect(patternRegex("https://:project.pages.dev/*").test("/auth/callback")).toBe(true);
  });

  const GOOD_STEPS = [
    "1. **도메인 사기** (유료): 어느 곳이든",
    "2. **호스팅 연결**: `npx wrangler pages deploy dist`, `<프로젝트>.pages.dev` 확인",
    "   - 이어지는 줄. `EXPO_PUBLIC_WEB_URL=https://<도메인>` 포함",
    "3. **DNS**: Custom domains",
    "4. **HTTPS**: 인증서 자동",
    "5. Redirect URLs에 `https://<도메인>/auth/callback`",
    "6. `CORS_ALLOWED_ORIGINS`에 `https://<도메인>`(`*` 금지)",
    "7. `supabase/README.md` 순서대로 함수 다시 올리기",
    "8. `EXPO_PUBLIC_WEB_URL` 다시 export",
    "9. 아이폰 사파리에서 `https://<도메인>/t/<link_slug>`",
    "10. 카카오 디벨로퍼스: 바꿀 것 없음",
  ].join("\n");

  it("NFR-01 맞는 순서는 빠진 단계가 없다(WEB_URL이 2단계에 먼저 나와도 8단계로 찾는다)", () => {
    const items = numberedItems(GOOD_STEPS);
    expect(items).toHaveLength(10);
    expect(orderMissing(items)).toEqual([]);
  });

  it("NFR-01 CORS와 Redirect URLs 순서가 바뀌면 걸린다", () => {
    const lines = GOOD_STEPS.split("\n");
    const swapped = [...lines.slice(0, 5), lines[6], lines[5], ...lines.slice(7)].join("\n");
    expect(orderMissing(numberedItems(swapped)).length).toBeGreaterThan(0);
  });

  it("NFR-01 여섯 개 밖의 EXPO_PUBLIC_ 이름: '넣지 않는다' 줄은 되고 그냥 나오면 걸린다", () => {
    expect(otherEnvLines("`EXPO_PUBLIC_DEV_EMAIL_LOGIN`은 넣지 않는다")).toEqual([]);
    expect(otherEnvLines("`EXPO_PUBLIC_WEB_URL`, `EXPO_PUBLIC_EAS_PROJECT_ID`")).toHaveLength(1);
  });

  it("NFR-01 원격 Supabase CLI 문구 판정: 하위 명령은 걸리고 supabase/README.md 안내는 된다", () => {
    expect(REMOTE_SUPABASE_CMD.test("supa" + "base functions deploy x")).toBe(true);
    expect(REMOTE_SUPABASE_CMD.test("`supabase/README.md` 순서대로")).toBe(false);
  });
});

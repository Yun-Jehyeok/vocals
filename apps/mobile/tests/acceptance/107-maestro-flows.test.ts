/// <reference types="node" />
// #107 Maestro 실기기 시나리오 문구 검사(QA) — 시나리오 YAML을 읽어 판정하는 검사. 기기 없이 pnpm check에서 돈다.
// 근거: 이슈 #107 완료 조건, PM 실기기 체크리스트(48항목), docs.maestro.dev(명령 목록·선택자·Workspace configuration).
//
// 보는 것
//   1. 시나리오(tests/acceptance/maestro/**/*.yaml)가 YAML로 읽히고, 머리(appId) + 명령 목록 두 문서다.
//      명령 이름은 Maestro 공식 명령 목록에 있는 것만 쓴다. launchApp·clearState·clearKeychain은 막는다(Expo Go·로그인 유지).
//   2. 시나리오가 화면에서 찾는 글자(tapOn·assertVisible·scrollUntilVisible·extendedWaitUntil 등의 text)가
//      앱 소스(apps/mobile/app, apps/mobile/src, packages/shared/src, 주석 제외) 또는 모드 파일(supabase/test-project/*.sql)에 있다.
//      앱 문구가 바뀌면 이 검사가 실패한다 → 시나리오를 함께 고친다.
//   3. 시나리오 머리 주석(체크리스트 번호·모드·전제·데이터)과 README 자동/수동 표가 서로 맞고 1~48을 빠짐없이 덮는다.
//
// 글자 비교 규칙(정규식이라 그대로 비교할 수 없다)
//   - \ 다음 글자는 글자 그대로. .* .+ | ${…}(실행 때 넣는 값)에서 끊는다. (?i)는 건너뛴다.
//   - 모드 파일의 더미 값(이름·제목 등, SQL 따옴표 안 2글자 이상)은 먼저 지운다(앱 문구와 더미 값이 붙은 글자를 나누려고).
//   - 숫자에서 끊고(개수·날짜는 데이터라서), 앞뒤 공백·문장부호를 떼어 2글자 이상만 본다. 공백은 하나로 모아 비교한다.
//   - 이스케이프하지 않은 ( ) [ ] { } + ? * ^ $ 는 실수로 본다(Maestro 글자 찾기는 정규식이다).
//   - 읽기 이름은 앱이 ", "로 이어 만들므로(예: "읽지 않음, " + 알림 문구), 통째로 없으면 ", " 조각마다 찾는다.
//   - 예외: 시스템 대화상자 버튼 글자 "OK"(앱 문구가 아니다, common/dismiss-alert.yaml).
import { createRequire } from "node:module";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const APP_DIR = join(__dirname, "..", "..");
const REPO_DIR = join(APP_DIR, "..", "..");
const FLOW_DIR = join(__dirname, "maestro");
const MODE_DIR = join(REPO_DIR, "supabase", "test-project");
const rel = (path: string) => relative(FLOW_DIR, path).split("\\").join("/");
const read = (path: string) => readFileSync(path, "utf8");

// yaml은 앱의 직접 의존성이 아니라 @expo/ngrok(앱 devDependency)을 거쳐 읽는다.
type YamlDoc = { errors: unknown[]; toJSON(): unknown };
const YAML = createRequire(require.resolve("@expo/ngrok/package.json"))("yaml") as {
  parseAllDocuments(src: string): YamlDoc[];
};

/** docs.maestro.dev "Commands available"(2026-12 확인)의 명령 이름 */
const MAESTRO_COMMANDS = new Set([
  "addMedia",
  "assertDarkMode",
  "assertLightMode",
  "assertNoDefectsWithAI",
  "assertNotVisible",
  "assertScreenshot",
  "assertTrue",
  "assertVisible",
  "assertWithAI",
  "back",
  "clearKeychain",
  "clearState",
  "copyTextFrom",
  "doubleTapOn",
  "eraseText",
  "evalScript",
  "extendedWaitUntil",
  "extractTextWithAI",
  "hideKeyboard",
  "inputText",
  "killApp",
  "launchApp",
  "longPressOn",
  "openLink",
  "pasteText",
  "pressKey",
  "repeat",
  "retry",
  "runFlow",
  "runScript",
  "scroll",
  "scrollUntilVisible",
  "setAirplaneMode",
  "setClipboard",
  "setDarkMode",
  "setLocation",
  "setOrientation",
  "setPermissions",
  "startRecording",
  "stopApp",
  "stopRecording",
  "swipe",
  "takeScreenshot",
  "tapOn",
  "toggleAirplaneMode",
  "toggleDarkMode",
  "travel",
  "waitForAnimationToEnd",
]);
/** Expo Go는 openLink로 열고, 카카오 로그인 세션을 지우면 안 된다 */
const FORBIDDEN_COMMANDS = new Set(["launchApp", "clearState", "clearKeychain"]);
/** 앱 문구가 아닌 글자(시스템 대화상자 버튼) */
const SYSTEM_TEXT = new Set(["OK"]);
const SELECTOR_COMMANDS = new Set([
  "tapOn",
  "doubleTapOn",
  "longPressOn",
  "assertVisible",
  "assertNotVisible",
  "copyTextFrom",
]);
const RELATIONS = [
  "below",
  "above",
  "leftOf",
  "rightOf",
  "childOf",
  "containsChild",
  "containsDescendants",
];

function walk(dir: string, accept: (name: string) => boolean, skip = new Set<string>()): string[] {
  const out: string[] = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    if (skip.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path, accept, skip));
    else if (accept(name)) out.push(path);
  }
  return out;
}

const yamlFiles = walk(FLOW_DIR, (n) => n.endsWith(".yaml") || n.endsWith(".yml"));
const isCommon = (path: string) => rel(path).startsWith("common/");
const isConfig = (path: string) => /(^|\/)config\.ya?ml$/.test(rel(path));
const scenarioFiles = yamlFiles.filter((p) => !isCommon(p) && !isConfig(p));
const flowFiles = yamlFiles.filter((p) => !isConfig(p));

type Command = string | Record<string, unknown>;
function parseFlow(path: string): { header: Record<string, unknown>; commands: Command[] } {
  const docs = YAML.parseAllDocuments(read(path));
  const errors = docs.flatMap((d) => d.errors.map(String));
  if (errors.length) throw new Error(`${rel(path)} YAML 오류: ${errors.join("; ")}`);
  if (docs.length !== 2)
    throw new Error(`${rel(path)}: 머리와 명령 목록 두 문서여야 한다(지금 ${docs.length})`);
  return {
    header: (docs[0]?.toJSON() ?? {}) as Record<string, unknown>,
    commands: (docs[1]?.toJSON() ?? []) as Command[],
  };
}

/** 명령 하나하나(runFlow·repeat·retry 안의 commands까지) */
function eachCommand(commands: Command[], visit: (name: string, arg: unknown) => void) {
  for (const command of commands) {
    if (typeof command === "string") {
      visit(command, undefined);
      continue;
    }
    const keys = Object.keys(command ?? {});
    if (keys.length !== 1) {
      visit(`<명령 하나가 아님: ${keys.join(",")}>`, undefined);
      continue;
    }
    const name = keys[0] ?? "";
    const arg = command[name];
    visit(name, arg);
    if (arg && typeof arg === "object" && Array.isArray((arg as { commands?: unknown }).commands)) {
      eachCommand((arg as { commands: Command[] }).commands, visit);
    }
  }
}

/** 선택자(문자열 또는 {text, 관계 선택자…})에서 화면 글자 */
function selectorTexts(selector: unknown): string[] {
  if (typeof selector === "string") return [selector];
  if (!selector || typeof selector !== "object") return [];
  const s = selector as Record<string, unknown>;
  const out: string[] = [];
  if (typeof s.text === "string") out.push(s.text);
  for (const r of RELATIONS) out.push(...selectorTexts(s[r]));
  return out;
}

/** 명령이 화면에서 찾는 글자(입력하는 글자·스크린샷 이름은 아니다) */
function screenTexts(name: string, arg: unknown): string[] {
  if (SELECTOR_COMMANDS.has(name)) return selectorTexts(arg);
  const a = (arg ?? {}) as Record<string, unknown>;
  if (name === "scrollUntilVisible") return selectorTexts(a.element);
  if (name === "extendedWaitUntil")
    return [...selectorTexts(a.visible), ...selectorTexts(a.notVisible)];
  if (name === "runFlow") {
    const when = (a.when ?? {}) as Record<string, unknown>;
    const env = (a.env ?? {}) as Record<string, unknown>;
    return [
      ...selectorTexts(when.visible),
      ...selectorTexts(when.notVisible),
      ...(typeof env.WAIT_FOR === "string" ? [env.WAIT_FOR] : []),
    ];
  }
  return [];
}

/** 모든 흐름의 (파일, 글자) */
function allScreenTexts(): { file: string; text: string }[] {
  const out: { file: string; text: string }[] = [];
  for (const path of flowFiles) {
    eachCommand(parseFlow(path).commands, (name, arg) => {
      for (const text of screenTexts(name, arg)) out.push({ file: rel(path), text });
    });
  }
  return out;
}

const SPECIAL = new Set(["(", ")", "[", "]", "{", "}", "+", "?", "*", "^", "$"]);
/** 정규식 글자를 글자 그대로인 조각으로 나눈다. 이스케이프하지 않은 특수 문자는 problems에 */
function literalPieces(pattern: string): { pieces: string[]; problems: string[] } {
  const pieces: string[] = [];
  const problems: string[] = [];
  let cur = "";
  const cut = () => {
    pieces.push(cur);
    cur = "";
  };
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "\\") {
      if (i + 1 < pattern.length) cur += pattern[++i];
      continue;
    }
    if (pattern.startsWith("${", i)) {
      const end = pattern.indexOf("}", i);
      cut();
      i = end < 0 ? pattern.length : end;
      continue;
    }
    if (pattern.startsWith("(?i)", i)) {
      i += 3;
      continue;
    }
    if (c === "." && (pattern[i + 1] === "*" || pattern[i + 1] === "+")) {
      cut();
      i++;
      continue;
    }
    if (c === "|") {
      cut();
      continue;
    }
    if (c !== undefined && SPECIAL.has(c)) {
      problems.push(`이스케이프하지 않은 "${c}"`);
      cut();
      continue;
    }
    cur += c;
  }
  cut();
  return { pieces, problems };
}

const collapse = (s: string) => s.replace(/\s+/g, " ");
const stripComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");

const modeFiles = walk(MODE_DIR, (n) => n.endsWith(".sql") && !n.includes("cleanup"));
const modeSql = modeFiles.map(read).join("\n");

/** 모드 파일 따옴표 안의 더미 값(2글자 이상, 긴 것부터) */
function dummyValues(): string[] {
  const values = new Set<string>();
  for (const m of modeSql.matchAll(/(E?)'((?:[^']|'')*)'/g)) {
    const raw = (m[2] ?? "").replace(/''/g, "'");
    for (const v of m[1] ? raw.split("\\n") : [raw]) if (v.trim().length >= 2) values.add(v.trim());
  }
  return [...values].sort((a, b) => b.length - a.length);
}

function textCorpus(): string {
  const skip = new Set(["node_modules", ".expo", "tests", "ios", "android", "__tests__"]);
  const code = (n: string) => /\.[cm]?[jt]sx?$/.test(n) && !/\.(test|spec)\./.test(n);
  const files = [
    ...walk(join(APP_DIR, "app"), code, skip),
    ...walk(join(APP_DIR, "src"), code, skip),
    ...walk(join(REPO_DIR, "packages", "shared", "src"), code, skip),
  ];
  return collapse(files.map((f) => stripComments(read(f))).join("\n"));
}

const TRIM = /^[\s·,.:;!?…~\-–—/()'"]+|[\s·,.:;!?…~\-–—/()'"]+$/gu;
/** 비교할 조각: 더미 값을 지우고 숫자에서 끊고 앞뒤를 다듬은 2글자 이상 */
function fragmentsToCheck(piece: string, dummies: string[]): string[] {
  let rest = piece;
  // 더미 값 자리를 숫자로 바꿔 숫자와 함께 끊는다
  for (const d of dummies) rest = rest.split(d).join("0");
  return rest
    .split(/\d+/)
    .map((f) => collapse(f).replace(TRIM, ""))
    .filter((f) => [...f].length >= 2 && !SYSTEM_TEXT.has(f));
}

describe("#107 Maestro 실기기 시나리오 — NFR-01", () => {
  it("NFR-01 시나리오 폴더에 흐름이 있고 계정 상태별 폴더로 나뉜다", () => {
    const folders = new Set(scenarioFiles.map((p) => rel(p).split("/")[0]));
    for (const f of ["signup", "student", "trainer", "trainer-pending", "trainer-rejected"]) {
      expect(folders).toContain(f);
    }
    expect(existsSync(join(FLOW_DIR, "common", "open-app.yaml"))).toBe(true);
    // 폴더 실행은 바로 아래 파일만 돈다(Maestro 기본 flows "*") → 시나리오는 한 단계 깊이에만 둔다
    for (const p of scenarioFiles) expect(rel(p).split("/")).toHaveLength(2);
  });

  it.each(flowFiles.map((p) => [rel(p), p]))(
    "NFR-01 %s: YAML로 읽히고 머리 appId가 Expo Go, 명령은 Maestro 명령만 쓴다",
    (_name, path) => {
      const { header, commands } = parseFlow(path);
      expect(header.appId).toBe("host.exp.exponent");
      expect(Array.isArray(commands)).toBe(true);
      expect(commands.length).toBeGreaterThan(0);
      const unknown: string[] = [];
      const forbidden: string[] = [];
      const missingFiles: string[] = [];
      eachCommand(commands, (name, arg) => {
        if (!MAESTRO_COMMANDS.has(name)) unknown.push(name);
        if (FORBIDDEN_COMMANDS.has(name)) forbidden.push(name);
        if (name === "runFlow") {
          const file = typeof arg === "string" ? arg : (arg as { file?: string })?.file;
          if (file && !existsSync(join(dirname(path), file))) missingFiles.push(file);
        }
      });
      expect(unknown).toEqual([]);
      expect(forbidden).toEqual([]);
      expect(missingFiles).toEqual([]);
    },
  );

  it("NFR-01 폴더 설정(config.yaml)의 flowsOrder가 같은 폴더의 흐름 파일을 가리킨다", () => {
    for (const path of yamlFiles.filter(isConfig)) {
      const docs = YAML.parseAllDocuments(read(path));
      expect(docs).toHaveLength(1);
      expect(docs[0]?.errors).toEqual([]);
      const config = docs[0]?.toJSON() as { executionOrder?: { flowsOrder?: string[] } };
      for (const name of config.executionOrder?.flowsOrder ?? []) {
        expect(
          [`${name}.yaml`, `${name}.yml`].some((f) => existsSync(join(dirname(path), f))),
        ).toBe(true);
      }
    }
  });

  it.each(scenarioFiles.map((p) => [rel(p), p]))(
    "NFR-01 %s: 머리 주석(체크리스트·모드·전제·데이터), 앱 열기, 스크린샷이 있다",
    (_name, path) => {
      const source = read(path);
      const numbers = (source.match(/^# 체크리스트: (.+)$/m)?.[1] ?? "").match(/\d+/g) ?? [];
      expect(numbers.length).toBeGreaterThan(0);
      for (const n of numbers) expect(Number(n)).toBeGreaterThanOrEqual(1);
      for (const n of numbers) expect(Number(n)).toBeLessThanOrEqual(48);
      for (const key of ["모드", "전제", "데이터"])
        expect(source).toMatch(new RegExp(`^# ${key}: \\S`, "m"));
      const { commands } = parseFlow(path);
      const first = commands[0] as { runFlow?: { file?: string; env?: Record<string, string> } };
      expect(first.runFlow?.file).toBe("../common/open-app.yaml");
      expect(first.runFlow?.env?.APP_URL).toBe("${APP_URL}");
      expect(first.runFlow?.env?.WAIT_FOR).toBeTruthy();
      let shots = 0;
      eachCommand(commands, (name) => {
        if (name === "takeScreenshot") shots++;
      });
      expect(shots).toBeGreaterThan(0);
    },
  );

  it("NFR-01 시나리오가 화면에서 찾는 글자가 앱 소스 또는 모드 파일에 있다(정규식 특수 문자는 이스케이프)", () => {
    const corpus = textCorpus();
    const sql = collapse(modeSql);
    const dummies = dummyValues();
    expect(corpus.length).toBeGreaterThan(1000);
    expect(dummies.length).toBeGreaterThan(10);
    const texts = allScreenTexts();
    expect(texts.length).toBeGreaterThan(50);
    const missing: string[] = [];
    const badRegex: string[] = [];
    let checked = 0;
    for (const { file, text } of texts) {
      const { pieces, problems } = literalPieces(text);
      for (const p of problems) badRegex.push(`${file}: "${text}" — ${p}`);
      for (const piece of pieces) {
        for (const fragment of fragmentsToCheck(piece, dummies)) {
          checked++;
          const found = (f: string) => corpus.includes(f) || sql.includes(f);
          // 읽기 이름(accessibilityLabel)은 앱이 "상태, 문구, 시각"처럼 ", "로 이어 만든다 → 통째로 없으면 쉼표 조각마다 찾는다
          const parts = fragment.split(", ").map((f) => f.replace(TRIM, ""));
          if (
            !found(fragment) &&
            !(parts.length > 1 && parts.every((f) => [...f].length >= 2 && found(f)))
          ) {
            missing.push(`${file}: "${text}" 의 "${fragment}"`);
          }
        }
      }
    }
    expect(badRegex).toEqual([]);
    expect(missing).toEqual([]);
    expect(checked).toBeGreaterThan(50);
  });

  it("NFR-01 README 자동/수동 표가 1~48을 한 번씩 덮고, 자동 번호가 시나리오 머리 번호와 같다", () => {
    const readme = read(join(FLOW_DIR, "README.md"));
    const rows = readme
      .split("\n")
      .map((line) => line.split("|").map((c) => c.trim()))
      .filter((cells) => cells.length > 6 && /^\d+$/.test(cells[1] ?? ""));
    const numbers = rows.map((c) => Number(c[1]));
    expect([...numbers].sort((a, b) => a - b)).toEqual(Array.from({ length: 48 }, (_, i) => i + 1));
    for (const c of rows) expect(["자동", "일부 자동", "수동"]).toContain(c[4]);
    const automated = new Set(rows.filter((c) => c[4] !== "수동").map((c) => Number(c[1])));
    const covered = new Set<number>();
    for (const path of scenarioFiles) {
      const line = read(path).match(/^# 체크리스트: (.+)$/m)?.[1] ?? "";
      for (const n of line.match(/\d+/g) ?? []) covered.add(Number(n));
    }
    expect([...covered].sort((a, b) => a - b)).toEqual([...automated].sort((a, b) => a - b));
    // 표가 가리키는 시나리오 파일이 있다
    for (const c of rows) {
      for (const m of (c[5] ?? "").matchAll(/`([\w-]+\/[\w-]+\.yaml)`/g)) {
        expect(existsSync(join(FLOW_DIR, m[1] ?? ""))).toBe(true);
      }
    }
  });

  it("NFR-01 글자 비교 규칙: 이스케이프·변수·더미 값·숫자를 나눈다", () => {
    expect(literalPieces("트레이너에게 받은 링크가 있나요\\?")).toEqual({
      pieces: ["트레이너에게 받은 링크가 있나요?"],
      problems: [],
    });
    expect(literalPieces("있나요?").problems).toEqual(['이스케이프하지 않은 "?"']);
    expect(literalPieces("일정 수정|일정 입력").pieces).toEqual(["일정 수정", "일정 입력"]);
    expect(literalPieces("${NAME} 트레이너님").pieces).toEqual(["", " 트레이너님"]);
    expect(literalPieces(".*단체.*").pieces).toEqual(["", "단체", ""]);
    expect(fragmentsToCheck("한소리 트레이너님", ["한소리"])).toEqual(["트레이너님"]);
    expect(fragmentsToCheck("남은 1회 / 4회 · ", [])).toEqual(["남은"]);
    expect(fragmentsToCheck("OK", [])).toEqual([]);
  });
});

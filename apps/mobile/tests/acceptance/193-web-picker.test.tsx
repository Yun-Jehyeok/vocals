// #193 웹 앱 2 인수 테스트(QA) — 렌더 테스트: 날짜·시간 고르기(DateTimePickerField, DueDatePicker.tsx) 웹 대체.
// 근거: 이슈 #193 조사표 "날짜·시간 고르기"(웹은 Platform.OS가 ios·android가 아니어서 눌러도 아무것도 열리지 않는다 →
//   T-15 숙제 마감, T-09 고정 일정, T-14 보강이 막힘), 완료 조건 9·16, docs/tech-stack.md 3.13("웹 입력"),
//   docs/design.md 5장 T-15 마감일(Asia/Seoul로 보여 주고 저장). PRD NFR-01.
//
// 이 칸은 T-15(mode datetime)·T-09(date·time)·T-14(date·time)·회차 변경 시트가 함께 쓴다. 화면마다 따로 열지 않고 부품을 웹으로 그려
//   판정한다(세 화면은 같은 부품의 onChange 값을 저장한다). 웹 입력의 모양(칸 안 펼침·시트·브라우저 입력)은 디자인이 정한다.
//
// ---------------------------------------------------------------------------
// 개발에게 드리는 계약(문서에 없는 구체 사항). 다르게 하려면 `[질문] 받는 역할: QA`
// ---------------------------------------------------------------------------
// - 웹 분기는 실행 때 react-native `Platform.OS === "web"`(#192와 같다).
// - 웹에서 칸(role button, 이름 "<label>, <값 또는 안내>" 그대로)을 누르면 값을 넣는 입력이 나타난다. 입력은 다음 중 하나:
//   · 브라우저 입력(react-native-web가 그리는 host 요소 `input`): type "date"(값 "YYYY-MM-DD"), "time"("HH:MM", 24시간),
//     "datetime-local"("YYYY-MM-DDTHH:MM"). 값이 바뀌면 onChange(event.target.value).
//   · TextInput(onChangeText): 같은 글자 형식. 이름(accessibilityLabel·aria-label)에 "날짜"·"시각"(또는 "시간")을 넣는다.
//   mode datetime은 datetime-local 하나 또는 날짜·시각 두 칸(날짜가 먼저), date·time은 한 칸.
// - 확정: 입력 뒤에 role button "고르기"(iOS 시트와 같은 이름)가 보이면 누른다. 없으면 값을 넣는 것으로 끝난다.
//   부품의 onChange는 마지막으로 부른 값이 넣은 값이어야 한다(중간 값을 부를 수 있다).
// - 시간대: 넣은 날짜·시각은 Asia/Seoul로 읽는다(기기·브라우저 시간대와 관계없음. 이 테스트는 TZ=UTC).
//   date 모드는 그 서울 날짜, time 모드는 그 서울 시·분이 onChange 값에 있어야 한다(나머지 부분은 보지 않는다).
// - 값이 있으면(value) 입력을 열 때 그 값(서울 기준)으로 채운다(value 또는 defaultValue).
// - 웹에서 @react-native-community/datetimepicker(DateTimePickerAndroid.open, 기본 내보내기 컴포넌트)를 부르지 않는다(웹 미지원).
// - 네이티브(Android 대화상자, iOS 시트 + [고르기])는 그대로.
import * as routerTesting from "expo-router/testing-library";
import type * as ReactModule from "react";
import type * as ReactNativeModule from "react-native";
import type * as PickerModule from "../../src/components/DueDatePicker";

jest.mock("@react-native-community/datetimepicker", () => mockDateTimePickerModule());

process.env.TZ = "UTC";

type Os = "ios" | "android" | "web";

function createDoubles() {
  return {
    androidOpens: [] as Record<string, unknown>[],
    nativeRenders: 0,
  };
}
type Doubles = ReturnType<typeof createDoubles>;
function mockDoubles(): Doubles {
  const g = globalThis as unknown as { __qa193p?: Doubles };
  if (!g.__qa193p) g.__qa193p = createDoubles();
  return g.__qa193p;
}
const d = mockDoubles;

function mockDateTimePickerModule() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require("react") as typeof ReactModule;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require("react-native") as typeof ReactNativeModule;
  const Picker = (props: Record<string, unknown>) => {
    mockDoubles().nativeRenders += 1;
    return React.createElement(View, { testID: "qa193-native-picker", ...props });
  };
  return {
    __esModule: true,
    default: Picker,
    DateTimePickerAndroid: {
      open: (args: Record<string, unknown>) => void mockDoubles().androidOpens.push(args),
      dismiss: async () => true,
    },
  };
}

// ---------------------------------------------------------------------------
// 플랫폼별 렌더(#192와 같은 방법)
// ---------------------------------------------------------------------------

const sharedRN = jest.requireActual<typeof ReactNativeModule>("react-native");
const sharedReact = jest.requireActual<typeof ReactModule>("react");
const realPlatform = { OS: sharedRN.Platform.OS, select: sharedRN.Platform.select };
function setPlatform(os: Os) {
  const platform = sharedRN.Platform as unknown as Record<string, unknown>;
  platform.OS = os;
  platform.select = (spec: Record<string, unknown>) =>
    os in spec ? spec[os] : os !== "web" && "native" in spec ? spec.native : spec.default;
}
function restorePlatform() {
  const platform = sharedRN.Platform as unknown as Record<string, unknown>;
  platform.OS = realPlatform.OS;
  platform.select = realPlatform.select;
}

type Node = {
  type: unknown;
  props: Record<string, unknown>;
  parent: Node | null;
  children: (Node | string)[];
};
type Mode = "datetime" | "date" | "time";
type Lib = typeof routerTesting;

const lib: Lib = routerTesting;
const SHARED = [
  "react",
  "react/jsx-runtime",
  "react/jsx-dev-runtime",
  "react-native",
  "react-native-safe-area-context",
] as const;
const sharedLibs = new Map<string, unknown>(SHARED.map((n) => [n, jest.requireActual(n)]));
function load(os: Os): typeof PickerModule {
  jest.resetModules();
  for (const [name, mod] of sharedLibs) jest.doMock(name, () => mod);
  setPlatform(os);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("../../src/components/DueDatePicker") as typeof PickerModule;
}

const LABEL = "마감일";

async function renderField(
  os: Os,
  props: { mode: Mode; value?: Date | null; label?: string },
): Promise<{ onChange: jest.Mock }> {
  const { DateTimePickerField } = load(os);
  const onChange = jest.fn();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { SafeAreaProvider } = require("react-native-safe-area-context") as {
    SafeAreaProvider: ReactModule.ComponentType<Record<string, unknown>>;
  };
  await (lib as unknown as { render: (el: unknown) => Promise<unknown> }).render(
    sharedReact.createElement(
      SafeAreaProvider,
      {
        initialMetrics: {
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        },
      },
      sharedReact.createElement(DateTimePickerField, {
        label: props.label ?? LABEL,
        mode: props.mode,
        value: props.value ?? null,
        valueText: null,
        placeholder: "골라 주세요",
        onChange,
      }),
    ),
  );
  return { onChange };
}

function rootNode(): Node {
  return lib.screen.root as unknown as Node;
}
function allNodes(): Node[] {
  const out: Node[] = [];
  const walk = (n: Node | string) => {
    if (typeof n === "string") return;
    out.push(n);
    n.children.forEach(walk);
  };
  walk(rootNode());
  return out;
}
const nameOf = (n: Node) =>
  String(n.props.accessibilityLabel ?? n.props["aria-label"] ?? n.props.placeholder ?? "");

/** 값을 넣을 수 있는 입력(TextInput 또는 브라우저 input) */
function editables(): Node[] {
  return allNodes().filter(
    (n) =>
      n.type === "input" ||
      (typeof n.props.onChangeText === "function" && n.props.editable !== false),
  );
}
type Kind = "date" | "time" | "datetime";
function kindOf(n: Node): Kind | null {
  const t = String(n.props.type ?? "");
  if (t === "date") return "date";
  if (t === "time") return "time";
  if (t === "datetime-local") return "datetime";
  const name = nameOf(n);
  if (/날짜/.test(name)) return "date";
  if (/시각|시간/.test(name)) return "time";
  return null;
}

async function pressField() {
  const field = lib.screen.getAllByRole("button", { name: new RegExp(`^${LABEL}, `) })[0];
  await lib.act(async () => {
    lib.fireEvent.press(field as never);
  });
}
async function enter(n: Node, value: string) {
  await lib.act(async () => {
    if (typeof n.props.onChangeText === "function")
      (n.props.onChangeText as (v: string) => void)(value);
    else if (typeof n.props.onChange === "function")
      (n.props.onChange as (e: unknown) => void)({
        target: { value },
        currentTarget: { value },
        nativeEvent: { text: value },
        persist: () => undefined,
        preventDefault: () => undefined,
      });
    else throw new Error("입력에 onChangeText·onChange가 없다");
  });
}

/** 웹에서 칸을 눌러 날짜·시각을 넣고(있으면 [고르기]) onChange 마지막 값을 돌려준다 */
async function chooseOnWeb(
  onChange: jest.Mock,
  mode: Mode,
  date: string | null,
  time: string | null,
): Promise<Date | null> {
  await pressField();
  const inputs = editables();
  if (inputs.length === 0) throw new Error("웹에서 칸을 눌러도 값을 넣는 입력이 없다");
  const combined = inputs.find((n) => kindOf(n) === "datetime");
  if (combined) await enter(combined, `${date}T${time}`);
  else {
    const byKind = (k: Kind) => inputs.find((n) => kindOf(n) === k);
    const dateInput = byKind("date") ?? (mode !== "time" ? inputs[0] : undefined);
    const timeInput =
      byKind("time") ?? (mode === "time" ? inputs[0] : mode === "datetime" ? inputs[1] : undefined);
    if (date !== null) {
      if (!dateInput) throw new Error("날짜 입력이 없다");
      await enter(dateInput, date);
    }
    if (time !== null) {
      if (!timeInput) throw new Error("시각 입력이 없다");
      await enter(timeInput, time);
    }
  }
  const choose = lib.screen.queryAllByRole("button", { name: /^고르기$/ })[0];
  if (choose)
    await lib.act(async () => {
      lib.fireEvent.press(choose as never);
    });
  const last = onChange.mock.calls.at(-1)?.[0];
  return last instanceof Date ? last : null;
}

const seoul = (at: Date, part: "date" | "time") => {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const v = (t: string) => f.find((p) => p.type === t)?.value ?? "";
  return part === "date" ? `${v("year")}-${v("month")}-${v("day")}` : `${v("hour")}:${v("minute")}`;
};

beforeEach(() => {
  (globalThis as unknown as { __qa193p?: Doubles }).__qa193p = createDoubles();
});
afterEach(async () => {
  await lib.cleanup();
  restorePlatform();
  jest.restoreAllMocks();
});

jest.setTimeout(60_000);

// ===========================================================================

describe("#193 완료 조건 9 웹에서 날짜·시간을 고를 수 있고 값은 Asia/Seoul로 저장된다 — NFR-01", () => {
  it("NFR-01 웹 T-15 마감일(datetime): 2026-12-30 19:00을 넣으면 onChange가 서울 2026-12-30 19:00(= 10:00Z)이다", async () => {
    const { onChange } = await renderField("web", { mode: "datetime" });
    const at = await chooseOnWeb(onChange, "datetime", "2026-12-30", "19:00");
    expect(at?.toISOString()).toBe("2026-12-30T10:00:00.000Z");
  });

  it.each([
    ["2026-12-31", "23:55", "2026-12-31T14:55:00.000Z"],
    ["2027-01-01", "00:00", "2026-12-31T15:00:00.000Z"],
    ["2027-01-01", "08:59", "2026-12-31T23:59:00.000Z"],
  ])(
    "NFR-01 경계값 웹 datetime(UTC 날짜가 바뀌는 시각): 서울 %s %s → %s",
    async (date, time, iso) => {
      const { onChange } = await renderField("web", { mode: "datetime" });
      const at = await chooseOnWeb(onChange, "datetime", date, time);
      expect(at?.toISOString()).toBe(iso);
    },
  );

  it.each([["2027-01-04"], ["2027-01-01"], ["2026-12-31"]])(
    "NFR-01 웹 T-09 시작일·T-14 보강 날짜(date): %s을 넣으면 onChange 값의 서울 날짜가 그 날짜다",
    async (date) => {
      const { onChange } = await renderField("web", { mode: "date", label: LABEL });
      const at = await chooseOnWeb(onChange, "date", date, null);
      expect(at).not.toBeNull();
      expect(seoul(at as Date, "date")).toBe(date);
    },
  );

  it.each([["07:05"], ["19:00"], ["00:00"], ["23:55"]])(
    "NFR-01 웹 T-09 시각·T-14 보강 시각(time): %s를 넣으면 onChange 값의 서울 시·분이 그 값이다",
    async (time) => {
      const { onChange } = await renderField("web", { mode: "time" });
      const at = await chooseOnWeb(onChange, "time", null, time);
      expect(at).not.toBeNull();
      expect(seoul(at as Date, "time")).toBe(time);
    },
  );

  it("NFR-01 웹: 저장된 값이 있으면 입력을 열 때 그 서울 날짜·시각으로 채운다(앱에서 본 값과 같다)", async () => {
    await renderField("web", { mode: "datetime", value: new Date("2026-12-25T10:30:00.000Z") });
    await pressField();
    const shown = editables()
      .map((n) => String(n.props.value ?? n.props.defaultValue ?? ""))
      .join(" ");
    expect(shown).toMatch(/2026-12-25/);
    expect(shown).toMatch(/19:30/);
  });

  it("NFR-01 웹: 네이티브 선택기(@react-native-community/datetimepicker)를 부르지 않는다", async () => {
    const { onChange } = await renderField("web", { mode: "datetime" });
    await chooseOnWeb(onChange, "datetime", "2026-12-30", "19:00").catch(() => null);
    expect(d().androidOpens).toEqual([]);
    expect(d().nativeRenders).toBe(0);
  });
});

describe("#193 완료 조건 16 네이티브 날짜·시간 고르기는 그대로 — NFR-01", () => {
  it("NFR-01 android: 칸을 누르면 기기 대화상자(DateTimePickerAndroid.open, Asia/Seoul)를 연다", async () => {
    await renderField("android", { mode: "datetime" });
    await pressField();
    expect(d().androidOpens).toHaveLength(1);
    expect(d().androidOpens[0]).toEqual(expect.objectContaining({ timeZoneName: "Asia/Seoul" }));
  });

  it("NFR-01 ios: 칸을 누르면 시트 안 기기 선택기와 [고르기]가 보인다", async () => {
    await renderField("ios", { mode: "datetime" });
    await pressField();
    expect(d().nativeRenders).toBeGreaterThan(0);
    expect(lib.screen.queryAllByRole("button", { name: /^고르기$/ }).length).toBeGreaterThan(0);
  });
});

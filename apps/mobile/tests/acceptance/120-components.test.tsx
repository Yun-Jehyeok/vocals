// #120 [버그] Android에서 입력칸 안내 문구가 위로 붙어 잘림 — 재현(인수) 테스트(QA). 렌더 테스트, 공통 입력 컴포넌트.
// 근거: 이슈 #120 완료 조건 1~3, docs/design.md 2.2 body(16/24)·TextField(상자 52·여러 줄 최소 120)·
//   ChatComposer·FeedbackComposer·ReportSheet "기타", PRD NFR-01(iOS·Android 동시).
// 판정 기준은 120-input-style.ts 머리말. 화면 안의 입력(S-05 트레이너 링크·T-15 숙제 설명)은 120-app.test.tsx.
//
// 대상(2026-12-13 main 기준, 앱 소스의 <TextInput 검색 6곳 중 컴포넌트 4곳):
//   - components/Form.tsx TextField — 가입·프로필·트레이너 신청·일정 입력(단위 칸)·제출 화면의 공통 입력. 한 줄·여러 줄.
//   - components/Chat.tsx ChatComposer(라벨 "메시지", 여러 줄) · ReportForm "기타"(라벨 "신고 내용", 여러 줄)
//   - components/Feedback.tsx FeedbackComposer(라벨 "피드백 코멘트", 여러 줄)
//
// 방법: 테스트마다 jest.resetModules 뒤 react-native를 새로 읽어 Platform을 먼저 바꾸고(StyleSheet.create·Platform.select가
//   모듈을 읽을 때 정해지는 구현도 잡는다) 컴포넌트를 읽어 렌더한다. 컴포넌트는 내보낸 이름과 props로 렌더한다
//   (화면 계약: 라벨은 accessibilityLabel, 공통 입력은 TextField({ label, value, onChangeText, placeholder, multiline, … })).
import type * as ReactModule from "react";
import type * as ReactNativeModule from "react-native";
import type * as RNTL from "@testing-library/react-native";
import type * as SafeAreaNs from "react-native-safe-area-context";
import {
  BODY,
  androidMultilineProblems,
  androidSingleLineProblems,
  iosPick,
  setPlatform,
  type InputNode,
} from "./120-input-style";

type ReactNative = typeof ReactNativeModule;
type Kit = {
  react: typeof ReactModule;
  rn: ReactNative;
  lib: typeof RNTL;
  safe: typeof SafeAreaNs;
  form: Record<string, unknown>;
  chat: Record<string, unknown>;
  feedback: Record<string, unknown>;
};

jest.setTimeout(30_000);

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 24, left: 0, right: 0, bottom: 48 },
};

/** 지금 모듈 레지스트리에서 읽는다(resetModules 뒤 새 인스턴스) */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fresh = <T,>(name: string): T => require(name) as T;

function load(os: "android" | "ios"): Kit {
  jest.resetModules();
  const rn = fresh<ReactNative>("react-native");
  setPlatform(rn, os);
  return {
    react: fresh<typeof ReactModule>("react"),
    rn,
    lib: fresh<typeof RNTL>("@testing-library/react-native/pure"),
    safe: fresh<typeof SafeAreaNs>("react-native-safe-area-context"),
    form: fresh<Record<string, unknown>>("../../src/components/Form"),
    chat: fresh<Record<string, unknown>>("../../src/components/Chat"),
    feedback: fresh<Record<string, unknown>>("../../src/components/Feedback"),
  };
}

const noop = () => undefined;

type Case = {
  name: string;
  multiline: boolean;
  /** 렌더할 요소 */
  element: (k: Kit) => ReactModule.ReactElement;
  /** 입력 칸의 읽기 이름 */
  label: string;
  /** iOS 지금 값(완료 조건 3: 바뀌지 않는다) */
  ios: Record<string, unknown>;
};

const el = (k: Kit, comp: unknown, props: Record<string, unknown>) =>
  k.react.createElement(comp as never, props as never);

const CASES: Case[] = [
  {
    name: "TextField 한 줄(빈 칸, 안내 문구)",
    multiline: false,
    label: "닉네임",
    element: (k) =>
      el(k, k.form.TextField, {
        label: "닉네임",
        value: "",
        onChangeText: noop,
        placeholder: "2~12자로 적어 주세요",
      }),
    ios: { ...BODY, minHeight: 52, paddingHorizontal: 16, borderWidth: 1, borderRadius: 10 },
  },
  {
    name: "TextField 한 줄(값 있음 + 오류)",
    multiline: false,
    label: "닉네임",
    element: (k) =>
      el(k, k.form.TextField, {
        label: "닉네임",
        value: "새벽감성",
        onChangeText: noop,
        placeholder: "2~12자로 적어 주세요",
        error: "이미 쓰고 있는 닉네임이에요",
        max: 12,
      }),
    ios: { ...BODY, minHeight: 52, paddingHorizontal: 16, borderWidth: 2, borderRadius: 10 },
  },
  {
    name: "TextField 한 줄 단위 칸(T-09 '회', 숫자 키보드)",
    multiline: false,
    label: "총 회차",
    element: (k) =>
      el(k, k.form.TextField, {
        label: "총 회차",
        value: "",
        onChangeText: noop,
        placeholder: "8",
        keyboardType: "number-pad",
        unit: "회",
      }),
    ios: { ...BODY, minHeight: 52, paddingHorizontal: 16, borderWidth: 1, borderRadius: 10 },
  },
  {
    name: "TextField 한 줄 읽기 전용(editable false)",
    multiline: false,
    label: "이름",
    element: (k) =>
      el(k, k.form.TextField, {
        label: "이름",
        value: "",
        onChangeText: noop,
        placeholder: "이름",
        editable: false,
      }),
    ios: { ...BODY, minHeight: 52, paddingHorizontal: 16, borderWidth: 1, borderRadius: 10 },
  },
  {
    name: "TextField 여러 줄(소개 등, 빈 칸)",
    multiline: true,
    label: "소개",
    element: (k) =>
      el(k, k.form.TextField, {
        label: "소개",
        value: "",
        onChangeText: noop,
        placeholder: "어떤 레슨을 하는지 적어 주세요",
        multiline: true,
        max: 500,
      }),
    ios: {
      ...BODY,
      minHeight: 120,
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderWidth: 1,
      borderRadius: 10,
    },
  },
  {
    name: "TextField 여러 줄(값 있음)",
    multiline: true,
    label: "소개",
    element: (k) =>
      el(k, k.form.TextField, {
        label: "소개",
        value: "첫 줄\n둘째 줄",
        onChangeText: noop,
        multiline: true,
      }),
    ios: {
      ...BODY,
      minHeight: 120,
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderWidth: 2,
      borderRadius: 10,
    },
  },
  {
    name: "ChatComposer 메시지 입력(S-18·S-21·T-22)",
    multiline: true,
    label: "메시지",
    element: (k) =>
      el(k, k.chat.ChatComposer, {
        value: "",
        onChangeText: noop,
        canSend: false,
        sending: false,
        error: null,
        onSend: noop,
      }),
    ios: {
      ...BODY,
      minHeight: 48,
      maxHeight: 120,
      paddingVertical: 12,
      paddingHorizontal: 14,
      borderWidth: 1,
      borderRadius: 10,
    },
  },
  {
    name: "ReportForm 기타 '신고 내용' 입력(신고 시트)",
    multiline: true,
    label: "신고 내용",
    element: (k) =>
      el(k, k.chat.ReportForm, {
        reason: "기타",
        other: "",
        sending: false,
        failed: false,
        onReason: noop,
        onOther: noop,
        onSubmit: noop,
      }),
    ios: {
      ...BODY,
      minHeight: 96,
      paddingVertical: 12,
      paddingHorizontal: 14,
      borderWidth: 1,
      borderRadius: 10,
    },
  },
  {
    name: "FeedbackComposer 코멘트 입력(T-18)",
    multiline: true,
    label: "피드백 코멘트",
    element: (k) =>
      el(k, k.feedback.FeedbackComposer, {
        value: "",
        onChangeText: noop,
        time: { kind: "none" },
        onRemoveTime: noop,
        canSend: false,
        sending: false,
        failed: false,
        onSend: noop,
      }),
    ios: {
      ...BODY,
      minHeight: 48,
      maxHeight: 120,
      paddingVertical: 12,
      paddingHorizontal: 14,
      borderWidth: 1,
      borderRadius: 10,
    },
  },
];

async function renderInput(os: "android" | "ios", c: Case): Promise<{ k: Kit; input: InputNode }> {
  const k = load(os);
  const tree = k.react.createElement(
    k.safe.SafeAreaProvider as never,
    { initialMetrics: METRICS } as never,
    c.element(k),
  );
  mounted = k;
  await k.lib.render(tree);
  const input = k.lib.screen.getByLabelText(c.label) as unknown as InputNode;
  expect(input.type).toBe("TextInput");
  return { k, input };
}

let mounted: Kit | null = null;
afterEach(async () => {
  const k = mounted;
  mounted = null;
  if (k) await k.lib.cleanup();
});

const single = CASES.filter((c) => !c.multiline);
const multi = CASES.filter((c) => c.multiline);

describe("#120 완료 조건 1 Android 한 줄 입력: 안내 문구·글자가 칸 세로 가운데에 오고 잘리지 않는다 — NFR-01", () => {
  it.each(single.map((c) => [c.name, c] as const))(
    "NFR-01 %s(Android): textAlignVertical center · includeFontPadding false · lineHeight가 칸을 밀지 않는다",
    async (_n, c) => {
      const { k, input } = await renderInput("android", c);
      expect(androidSingleLineProblems(k.rn, input)).toEqual([]);
      // 글자 크기는 design body 16 그대로
      expect(k.rn.StyleSheet.flatten(input.props.style as never)?.fontSize).toBe(BODY.fontSize);
    },
  );
});

describe("#120 완료 조건 2 Android 여러 줄 입력: 안내 문구가 위쪽 여백 안에서 시작하고 잘리지 않는다 — NFR-01", () => {
  it.each(multi.map((c) => [c.name, c] as const))(
    "NFR-01 %s(Android): textAlignVertical top · includeFontPadding false · 위 padding이 정해져 있다",
    async (_n, c) => {
      const { k, input } = await renderInput("android", c);
      expect(androidMultilineProblems(k.rn, input)).toEqual([]);
      expect(k.rn.StyleSheet.flatten(input.props.style as never)?.fontSize).toBe(BODY.fontSize);
    },
  );
});

describe("#120 완료 조건 3 iOS 모양은 바뀌지 않는다 — NFR-01", () => {
  it.each(CASES.map((c) => [c.name, c] as const))(
    "NFR-01 %s(iOS): 글자·높이·padding·테두리 값이 지금과 같다",
    async (_n, c) => {
      const { k, input } = await renderInput("ios", c);
      expect(iosPick(k.rn, input)).toMatchObject(c.ios);
      // iOS 칸 높이를 바꾸는 값이 새로 생기지 않는다(지금 없는 값: 없거나 0)
      const s = (k.rn.StyleSheet.flatten(input.props.style as never) ?? {}) as Record<
        string,
        unknown
      >;
      for (const key of ["height", "paddingTop", "paddingBottom", "paddingVertical"] as const) {
        if (!(key in c.ios)) expect([undefined, 0]).toContain(s[key]);
      }
    },
  );
});

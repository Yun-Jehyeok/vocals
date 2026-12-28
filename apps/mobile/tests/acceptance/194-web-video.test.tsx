// #194 웹 앱 3 반응형 — 영상 폭 인수 테스트(QA). 렌더 테스트, S-14 예시 영상(완료 조건 7, HW-09).
// 근거: 이슈 #194 범위("영상 폭(videoWidth)은 창 폭이 아니라 한 단 폭 기준")·완료 조건 7(창 폭 1280에서 S-14·S-16·T-18 영상이
//   한 단 폭을 넘지 않는다)·9(iOS·Android 배치 그대로), 팀장 결정 T1(docs/decisions.md 2026-12-28: 최대 폭 480~560, 값은 docs/design.md),
//   #160(160-app.test.tsx: 1개는 화면 안 너비 꽉, 2개 이상은 min(300, 화면 안 너비)). PRD HW-09·HW-02, NFR-01.
//   S-16·T-18 VideoPlayer는 고정 폭이 없고(aspectRatio 16:9로 부모를 채운다) 한 단 안이라는 것은 194-web-layout.test.tsx가 본다.
//
// 방법: #160 하네스(HomeworkDetailScreen을 바로 렌더, Dimensions·useWindowDimensions 모킹, expo-video 대역)를 복사하고,
//   플랫폼을 정한 뒤 화면 모듈을 새로 읽는다(Platform.OS 웹 모킹, #192와 같은 방법).
//
// 개발에게 드리는 계약(다르게 하려면 `[질문] 받는 역할: QA`):
// - 웹에서 S-14 예시 영상 너비의 "화면 너비"는 한 단 폭 = min(창 폭, M)이다(M = docs/design.md `web-max-width`).
//   이 테스트는 껍데기(루트 레이아웃) 없이 화면만 그리므로, 한 단 폭은 창 폭(useWindowDimensions·Dimensions)과 M만으로
//   계산되어야 한다(껍데기 Context가 없을 때도 같은 값). onLayout으로 재는 구현을 하려면 질문.
// - iOS·Android는 지금 그대로 창 폭 기준(#160의 1024 → 984 그대로).
import * as fs from "node:fs";
import * as path from "node:path";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";
import type * as ReactModule from "react";
import * as ReactNative from "react-native";
import type * as ReactNativeModule from "react-native";
import { Dimensions, StyleSheet } from "react-native";
import * as SafeArea from "react-native-safe-area-context";
import { SafeAreaProvider } from "react-native-safe-area-context";

type ReactTestInstance = ReturnType<typeof screen.getByRole>;

// ---------------------------------------------------------------------------
// 대역
// ---------------------------------------------------------------------------

const mockWindow = { width: 360, height: 800, scale: 2, fontScale: 1 };

jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: () => mockWindow,
}));

const mockLoadHomeworkDetail = jest.fn();
jest.mock("../../src/data/student", () => ({
  loadHomeworkDetail: (...args: unknown[]) => mockLoadHomeworkDetail(...args),
}));

const mockClient = {
  functions: {
    invoke: jest.fn(async (name: string, opts: { body: { video_id: string } }) =>
      name === "video-playback"
        ? {
            data: { ok: true, url: `https://stream.qa194v/${opts.body.video_id}.m3u8`, token: "t" },
            error: null,
          }
        : { data: null, error: new Error("unexpected") },
    ),
  },
};
jest.mock("../../src/auth/AuthProvider", () => ({ useAuth: () => ({ client: mockClient }) }));
jest.mock("../../src/account/AccountProvider", () => ({
  useStudent: () => ({ me: { id: "qa194v-student" } }),
}));
jest.mock("../../src/navigation/StudentShell", () => ({ useGoToTab: () => () => undefined }));
jest.mock("expo-router", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require("react") as typeof ReactModule;
  return {
    useRouter: () => ({ push: () => undefined, back: () => undefined, canGoBack: () => false }),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});
jest.mock("expo-video", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require("react") as typeof ReactModule;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require("react-native") as typeof ReactNativeModule;
  const makePlayer = () => ({
    play: () => undefined,
    pause: () => undefined,
    playing: false,
    currentTime: 0,
    timeUpdateEventInterval: 0,
    addListener: () => ({ remove: () => undefined }),
  });
  return {
    useVideoPlayer: (_source: unknown, setup?: (p: unknown) => void) => {
      const ref = React.useRef<ReturnType<typeof makePlayer> | null>(null);
      if (!ref.current) {
        ref.current = makePlayer();
        setup?.(ref.current);
      }
      return ref.current;
    },
    createVideoPlayer: () => makePlayer(),
    VideoView: (props: Record<string, unknown>) =>
      React.createElement(View, { ...props, testID: "qa194v-video-view" }),
  };
});

// ---------------------------------------------------------------------------
// 도우미
// ---------------------------------------------------------------------------

const SCREEN_X = 20;

function setWindowWidth(width: number) {
  mockWindow.width = width;
  jest.spyOn(Dimensions, "get").mockImplementation(() => ({ ...mockWindow }));
}

type Example = { id: string; video_id: string | null; duration_sec: number | null; ready: boolean };

function homework(examples: Example[]) {
  return {
    id: "qa194v-hw",
    title: "호흡 연습",
    body: "",
    due_at: "2026-12-30T14:59:00Z",
    trainer_name: "김트레이너",
    session_starts_at: null,
    examples,
    submissions: [],
    state: { submitted: false, deadline: null },
  };
}

const ready = (n: number): Example => ({
  id: `qa194v-hv-${n}`,
  video_id: `qa194v-video-${n}`,
  duration_sec: 95,
  ready: true,
});
const preparing = (n: number): Example => ({
  id: `qa194v-hv-${n}`,
  video_id: null,
  duration_sec: null,
  ready: false,
});

type Os = "ios" | "android" | "web";
let os: Os = "ios";
const realPlatform = { OS: ReactNative.Platform.OS, select: ReactNative.Platform.select };
function setPlatform(next: Os) {
  os = next;
  const platform = ReactNative.Platform as unknown as Record<string, unknown>;
  platform.OS = next;
  platform.select = (spec: Record<string, unknown>) =>
    next in spec ? spec[next] : next !== "web" && "native" in spec ? spec.native : spec.default;
}
function restorePlatform() {
  const platform = ReactNative.Platform as unknown as Record<string, unknown>;
  platform.OS = realPlatform.OS;
  platform.select = realPlatform.select;
}
/** 플랫폼을 정한 뒤 화면 모듈을 새로 읽는다(모듈을 읽을 때 Platform.OS를 보는 구현도 판정되게). React·RN은 같은 인스턴스 */
function loadScreen(
  platform: Os,
): (props: { homeworkId: string }) => ReactModule.ReactElement | null {
  jest.resetModules();
  jest.doMock("react", () => React);
  jest.doMock("react-native", () => ReactNative);
  jest.doMock("react-native-safe-area-context", () => SafeArea);
  // 모듈을 비운 뒤에 플랫폼·창 크기를 다시 건다(react-native의 Platform·Dimensions는 읽을 때 새로 가져온다, #192와 같은 순서)
  setPlatform(platform);
  setWindowWidth(mockWindow.width);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require("../../src/screens/HomeworkDetailScreen") as {
    HomeworkDetailScreen: (props: { homeworkId: string }) => ReactModule.ReactElement | null;
  };
  return mod.HomeworkDetailScreen;
}

async function renderDetail(examples: Example[], platform: Os = os) {
  const HomeworkDetailScreen = loadScreen(platform);
  mockLoadHomeworkDetail.mockResolvedValue(homework(examples));
  await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: mockWindow.width, height: mockWindow.height },
        insets: { top: 24, left: 0, right: 0, bottom: 24 },
      }}
    >
      <HomeworkDetailScreen homeworkId="qa194v-hw" />
    </SafeAreaProvider>,
  );
  await screen.findByText(examples.length > 1 ? `예시 영상 ${examples.length}개` : "예시 영상");
}

function flat(node: ReactTestInstance): Record<string, unknown> {
  const style = node.props.style;
  const resolved = typeof style === "function" ? style({ pressed: false }) : style;
  return (StyleSheet.flatten(resolved) ?? {}) as Record<string, unknown>;
}

function card(n: number): ReactTestInstance {
  return screen.getByRole("button", { name: new RegExp(`예시 영상 ${n}`) });
}

/** 숫자 width가 있는 가장 가까운 요소(자신 포함)와 그 style */
function sized(node: ReactTestInstance): Record<string, unknown> {
  let cur: ReactTestInstance | null = node;
  while (cur) {
    const s = flat(cur);
    if (typeof s.width === "number") return s;
    cur = cur.parent;
  }
  throw new Error("너비가 정해진 요소를 찾지 못함");
}

async function playAndMeasure(n: number): Promise<Record<string, unknown>> {
  await act(async () => {
    fireEvent.press(card(n));
  });
  const views = await screen.findAllByTestId("qa194v-video-view");
  expect(views).toHaveLength(1);
  return sized(views[0]!);
}

/** docs/design.md `web-max-width`(디자인이 정한 웹 한 단 최대 폭). 없으면 null(그동안 480~560 범위로 본다) */
function designMaxWidth(): number | null {
  const text = fs.readFileSync(path.resolve(__dirname, "../../../../docs/design.md"), "utf8");
  const m = /\|\s*`web-max-width`\s*\|\s*`?(\d+)(?:px)?`?\s*\|/.exec(text);
  return m ? Number(m[1]) : null;
}
/** 웹 한 단 안 너비(창 폭과 M 중 작은 것) − 좌우 screenX 기대값. M을 모르면 범위 */
function expectColumnInner(width: unknown, windowWidth: number) {
  const m = designMaxWidth();
  if (m !== null) expect(width).toBe(Math.min(windowWidth, m) - SCREEN_X * 2);
  else {
    expect(typeof width).toBe("number");
    expect(width as number).toBeGreaterThanOrEqual(480 - SCREEN_X * 2);
    expect(width as number).toBeLessThanOrEqual(560 - SCREEN_X * 2);
  }
}
function expect16x9(style: Record<string, unknown>) {
  const w = style.width as number;
  const ratio = style.aspectRatio;
  if (typeof ratio === "number") expect(ratio).toBeCloseTo(16 / 9, 3);
  else expect(style.height).toBeCloseTo((w * 9) / 16, 1);
}

jest.setTimeout(30000);

beforeEach(() => {
  setWindowWidth(390);
  setPlatform("web");
  mockClient.functions.invoke.mockClear();
});
afterEach(() => {
  restorePlatform();
  jest.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// 완료 조건
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// 완료 조건 7: 창 폭 1280에서 영상이 한 단 폭을 넘지 않는다(웹)
// ---------------------------------------------------------------------------

describe("#194 웹 S-14 예시 영상 폭은 한 단 기준 — HW-09 (완료 조건 7, T1)", () => {
  test("HW-09 웹 창 폭 1280, 예시 영상 1개 → 카드 너비 = min(1280, M) − 40(한 단 안 꽉), 16:9", async () => {
    setWindowWidth(1280);
    await renderDetail([ready(1)]);
    const s = flat(card(1));
    expectColumnInner(s.width, 1280);
    expect16x9(s);
  });

  test("HW-09 웹 창 폭 1280, 예시 영상 1개를 눌러 재생 → 인라인 플레이어도 min(1280, M) − 40", async () => {
    setWindowWidth(1280);
    await renderDetail([ready(1)]);
    const s = await playAndMeasure(1);
    expectColumnInner(s.width, 1280);
    expect16x9(s);
  });

  test("HW-09 웹 창 폭 1280, 준비 중 카드 1개도 min(1280, M) − 40", async () => {
    setWindowWidth(1280);
    await renderDetail([preparing(1)]);
    expectColumnInner(flat(card(1)).width, 1280);
  });

  test("HW-09 웹 창 폭 768, 예시 영상 1개 → min(768, M) − 40", async () => {
    setWindowWidth(768);
    await renderDetail([ready(1)]);
    expectColumnInner(flat(card(1)).width, 768);
  });

  test("HW-09 웹 창 폭 1280, 예시 영상 2개 → 카드마다 300(한 단 안 너비보다 작으니 300 그대로)", async () => {
    setWindowWidth(1280);
    await renderDetail([ready(1), ready(2)]);
    expect(flat(card(1)).width).toBe(300);
    expect(flat(card(2)).width).toBe(300);
  });

  test("HW-09 웹 창 폭 390(한 단 = 창), 예시 영상 1개 → 350(390 아트보드와 같다)", async () => {
    setWindowWidth(390);
    await renderDetail([ready(1)]);
    expect(flat(card(1)).width).toBe(350);
  });

  test("HW-09 웹 창 폭 430, 예시 영상 1개 → 390(M보다 좁은 창은 창 폭 그대로)", async () => {
    setWindowWidth(430);
    await renderDetail([ready(1)]);
    expect(flat(card(1)).width).toBe(390);
  });
});

describe.each(["ios", "android"] as const)(
  "#194 네이티브(%s) S-14 영상 폭 그대로 — NFR-01 (완료 조건 9)",
  (platform) => {
    test(`NFR-01 ${platform} 창 폭 1024, 예시 영상 1개 → 984(창 폭 기준, 상한 없음 #160 그대로)`, async () => {
      setWindowWidth(1024);
      await renderDetail([ready(1)], platform);
      expect(flat(card(1)).width).toBe(1024 - SCREEN_X * 2);
    });

    test(`NFR-01 ${platform} 창 폭 390, 예시 영상 1개 → 350`, async () => {
      setWindowWidth(390);
      await renderDetail([ready(1)], platform);
      expect(flat(card(1)).width).toBe(350);
    });
  },
);

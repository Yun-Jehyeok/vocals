// #160 [버그] 숙제 상세(S-14) 예시 영상 오른쪽이 잘려 모서리가 둥글지 않음 — 재현(인수) 테스트(QA). 렌더 테스트.
// 원래 이슈 #76(76-app.test.tsx). 근거: 이슈 #160 "원인(팀장 확인)", docs/design.md S-14 예시 영상("1개는 350 꽉 채움"은
//   390 기준 캔버스 값), theme spacing.screenX(20), 팀장 결정 2026-12-22(#160, 디자인 값 해석·되돌릴 수 있음).
//
// 완료 조건(이슈 본문이 비어 있어 팀장 결정을 옮겨 적음):
//   1. 예시 영상이 1개면 카드 너비 = 화면 너비 − 좌우 screenX(20 × 2), 부모를 꽉 채운다(360dp → 320, 430dp → 390).
//   2. 예시 영상이 2개 이상이면 카드 너비 = min(300, 화면 너비 − 좌우 screenX)(360dp → 300, 320dp → 280).
//   3. 높이는 16:9를 유지한다(aspectRatio 16/9 또는 height = width × 9/16).
//   4. "영상 준비 중" 카드(ready 아님)도 같은 너비다.
//   5. 카드를 눌러 재생 중인 인라인 VideoPlayer도 같은 너비다(1개·2개 이상 모두).
//
// 방법: HomeworkDetailScreen을 바로 렌더한다. 화면 너비는 react-native Dimensions.get("window")와 useWindowDimensions를
//   같은 값으로 모킹한다. 그래서 개발 구현은 창 너비(useWindowDimensions 또는 Dimensions)로 계산해야 이 테스트로 판정된다.
//   (부모 onLayout으로 재는 구현을 하려면 `[질문] 받는 역할: QA`)
// 데이터는 data/student의 loadHomeworkDetail을 대역으로 바꾸고, 재생 주소는 client.functions.invoke("video-playback") 대역이 준다.
// expo-video는 대역(VideoView = testID "qa160-video-view"). 카드 = role button, 이름에 "예시 영상 <n>"(#76과 같음).
// 재생기 너비는 VideoView에서 위로 올라가며 처음 만나는 숫자 width(평탄화한 style)로 본다.
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import type * as ReactModule from "react";
import type * as ReactNativeModule from "react-native";
import { Dimensions, StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { HomeworkDetailScreen } from "../../src/screens/HomeworkDetailScreen";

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
            data: { ok: true, url: `https://stream.qa160/${opts.body.video_id}.m3u8`, token: "t" },
            error: null,
          }
        : { data: null, error: new Error("unexpected") },
    ),
  },
};
jest.mock("../../src/auth/AuthProvider", () => ({ useAuth: () => ({ client: mockClient }) }));
jest.mock("../../src/account/AccountProvider", () => ({
  useStudent: () => ({ me: { id: "qa160-student" } }),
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
      React.createElement(View, { ...props, testID: "qa160-video-view" }),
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
    id: "qa160-hw",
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
  id: `qa160-hv-${n}`,
  video_id: `qa160-video-${n}`,
  duration_sec: 95,
  ready: true,
});
const preparing = (n: number): Example => ({
  id: `qa160-hv-${n}`,
  video_id: null,
  duration_sec: null,
  ready: false,
});

async function renderDetail(examples: Example[]) {
  mockLoadHomeworkDetail.mockResolvedValue(homework(examples));
  await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: mockWindow.width, height: mockWindow.height },
        insets: { top: 24, left: 0, right: 0, bottom: 24 },
      }}
    >
      <HomeworkDetailScreen homeworkId="qa160-hw" />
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

function expectWidth16x9(style: Record<string, unknown>, width: number) {
  expect(style.width).toBe(width);
  const ratio = style.aspectRatio;
  if (typeof ratio === "number") expect(ratio).toBeCloseTo(16 / 9, 3);
  else expect(style.height).toBeCloseTo((width * 9) / 16, 1);
}

async function playAndMeasure(n: number): Promise<Record<string, unknown>> {
  await act(async () => {
    fireEvent.press(card(n));
  });
  const views = await screen.findAllByTestId("qa160-video-view");
  expect(views).toHaveLength(1);
  return sized(views[0]!);
}

beforeEach(() => {
  setWindowWidth(360);
  mockClient.functions.invoke.mockClear();
});
afterEach(() => {
  jest.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// 완료 조건
// ---------------------------------------------------------------------------

describe("#160 S-14 예시 영상 너비(HW-02, 원래 #76)", () => {
  test("조건1·3: 360dp, 예시 영상 1개 → 카드 너비 320(=360−20×2), 16:9", async () => {
    await renderDetail([ready(1)]);
    expectWidth16x9(flat(card(1)), 360 - SCREEN_X * 2);
  });

  test("조건1·3: 430dp, 예시 영상 1개 → 카드 너비 390(부모 꽉 채움, 350 고정이 아님)", async () => {
    setWindowWidth(430);
    await renderDetail([ready(1)]);
    expectWidth16x9(flat(card(1)), 430 - SCREEN_X * 2);
  });

  test("조건4: 360dp, 예시 영상 1개가 준비 중 → 준비 중 카드도 320", async () => {
    await renderDetail([preparing(1)]);
    const c = card(1);
    expect(c.props.accessibilityLabel).toContain("영상 준비 중");
    expectWidth16x9(flat(c), 320);
  });

  test("조건5: 360dp, 예시 영상 1개를 눌러 재생 → 인라인 플레이어 너비 320, 16:9", async () => {
    await renderDetail([ready(1)]);
    const style = await playAndMeasure(1);
    expectWidth16x9(style, 320);
    expect(mockClient.functions.invoke).toHaveBeenCalledWith("video-playback", {
      body: { video_id: "qa160-video-1" },
    });
  });

  test("조건2·3·4: 360dp, 예시 영상 2개(하나는 준비 중) → 카드마다 300(=min(300, 320))", async () => {
    await renderDetail([ready(1), preparing(2)]);
    expectWidth16x9(flat(card(1)), 300);
    expectWidth16x9(flat(card(2)), 300);
  });

  test("조건2·3: 320dp, 예시 영상 2개 → 카드마다 280(=min(300, 320−40))", async () => {
    setWindowWidth(320);
    await renderDetail([ready(1), ready(2)]);
    expectWidth16x9(flat(card(1)), 280);
    expectWidth16x9(flat(card(2)), 280);
  });

  test("조건5: 320dp, 예시 영상 2개 중 첫째 재생 → 플레이어 280, 둘째 카드도 280", async () => {
    setWindowWidth(320);
    await renderDetail([ready(1), ready(2)]);
    const style = await playAndMeasure(1);
    expectWidth16x9(style, 280);
    expectWidth16x9(flat(card(2)), 280);
  });

  // 경계값(QA 판정 때 더함): 매우 넓은 창, 창 너비가 2×screenX 이하. 한 테스트에 한 번만 렌더한다.
  test("경계: 1024dp(태블릿), 예시 영상 1개 → 984(꽉 채움, 상한 없음)", async () => {
    setWindowWidth(1024);
    await renderDetail([ready(1)]);
    expectWidth16x9(flat(card(1)), 1024 - SCREEN_X * 2);
  });

  test("경계: 1024dp(태블릿), 예시 영상 2개 → 카드마다 300(상한 유지)", async () => {
    setWindowWidth(1024);
    await renderDetail([ready(1), ready(2)]);
    expectWidth16x9(flat(card(1)), 300);
    expectWidth16x9(flat(card(2)), 300);
  });

  test("경계: 창 너비 340dp(=300+2×screenX), 예시 영상 2개 → 정확히 300", async () => {
    setWindowWidth(340);
    await renderDetail([ready(1), ready(2)]);
    expectWidth16x9(flat(card(1)), 300);
  });

  test("경계: 창 너비 40dp(=2×screenX), 예시 영상 1개 → 너비 0(음수 아님)", async () => {
    setWindowWidth(40);
    await renderDetail([ready(1)]);
    expect(flat(card(1)).width).toBe(0);
  });

  test("경계: 창 너비 30dp(<2×screenX), 예시 영상 2개 → 카드마다 0(음수 아님)", async () => {
    setWindowWidth(30);
    await renderDetail([ready(1), preparing(2)]);
    expect(flat(card(1)).width).toBe(0);
    expect(flat(card(2)).width).toBe(0);
  });
});

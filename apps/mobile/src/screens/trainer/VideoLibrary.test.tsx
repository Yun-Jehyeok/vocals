// #105 개발 테스트: 아래쪽 안전 영역(NFR-01, docs/design.md 13장 safe area).
// - safeBottomPadding: 하단 바가 없으면 아래 여백에 insets.bottom을 더하고, 바가 있으면 다시 더하지 않는다.
// - T-16 영상 보관함(HW-05): T-15를 덮어 그릴 때 T-15의 하단 바가 숨으므로, 목록 스크롤 아래 여백에 insets.bottom을 더한다.
//   (인수 테스트 105-app 밖에서 같은 증상으로 찾은 화면)
import { render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { safeBottomPadding } from "../../components/Layout";
import { spacing } from "../../theme";
import { VideoLibrary } from "./VideoLibrary";

jest.mock("../../auth/AuthProvider", () => ({ useAuth: () => ({ client: {} }) }));
jest.mock("../../components/Toast", () => ({ useToast: () => ({ showToast: () => undefined }) }));
jest.mock("../../components/Video", () => ({ VideoPlayer: () => null }));
jest.mock("../../data/trainer", () => ({
  loadVideoLibrary: async () => [
    { id: "v1", duration_sec: 42, created_at: "2026-11-20T03:00:00Z" },
    { id: "v2", duration_sec: 75, created_at: "2026-11-19T03:00:00Z" },
  ],
  hideLibraryVideo: async () => undefined,
}));

/** Android 3버튼 내비게이션 바 정도 */
const INSETS = { top: 24, right: 0, bottom: 48, left: 0 };
const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: INSETS };

describe("#105 safeBottomPadding — NFR-01", () => {
  it("NFR-01 하단 바가 없으면 아래 여백 + insets.bottom", () => {
    expect(safeBottomPadding(spacing.space8, 48)).toBe(spacing.space8 + 48);
    expect(safeBottomPadding(spacing.space3, 34)).toBe(spacing.space3 + 34);
  });

  it("NFR-01 하단 바가 있으면 바가 더하므로 다시 더하지 않는다", () => {
    expect(safeBottomPadding(spacing.space8, 48, true)).toBe(spacing.space8);
  });

  it("NFR-01 안전 영역이 없으면(0) 기존 여백 그대로", () => {
    expect(safeBottomPadding(spacing.space8, 0)).toBe(spacing.space8);
  });
});

describe("#105 T-16 영상 보관함: 목록 아래 여백 — HW-05, NFR-01", () => {
  it("HW-05 T-16 목록 스크롤 아래 여백이 space8 + insets.bottom 이상", async () => {
    await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <VideoLibrary
          trainerId="t1"
          attachedIds={[]}
          remaining={3}
          onPick={() => undefined}
          onClose={() => undefined}
        />
      </SafeAreaProvider>,
    );
    await screen.findByText(/숙제에 붙일 예시 영상을 골라 주세요/);
    const scroll = screen.container.queryAll(
      (n) => n.type === "RCTScrollView" && n.props.horizontal !== true,
    )[0];
    expect(scroll).toBeDefined();
    const style = StyleSheet.flatten(scroll?.props.contentContainerStyle as never) as
      { paddingBottom?: number } | undefined;
    expect(style?.paddingBottom ?? 0).toBeGreaterThanOrEqual(spacing.space8 + INSETS.bottom);
  });
});

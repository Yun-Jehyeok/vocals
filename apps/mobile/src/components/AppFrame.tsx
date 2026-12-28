// 앱 바깥 틀(#194, docs/design.md 2.7 "웹·넓은 화면", 팀장 결정 T1): 안전 영역 제공자 + 웹 한 단.
// - iOS·Android: SafeAreaProvider만(지금 배치 그대로. 한 단·보이는 영역 높이를 쓰지 않는다).
// - 웹: 모든 화면(탭바·하단 고정 버튼·토스트 포함)을 폭 min(창 폭, web-max-width)인 한 단 안에 그리고 창 가운데에 둔다.
//   창이 한 단보다 넓으면 양옆은 web-backdrop, 한 단 양옆에 1 line 선. 한 단 높이는 브라우저가 지금 보이는 높이
//   (visualViewport.height, 없으면 innerHeight)라 아이폰 사파리 키보드·주소창에 따라 바로 바뀐다(동적이 아닌 vh는 쓰지 않는다).
//   바텀 시트는 Modal이라 이 한 단 밖(body)에 그려진다 — 시트 판에 같은 최대 폭을 직접 둔다(BottomSheet).
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { Platform, StyleSheet, View, useWindowDimensions } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { colors, sizes } from "../theme";

export function AppFrame({ children }: { children: ReactNode }) {
  return (
    <SafeAreaProvider>
      {Platform.OS === "web" ? <WebColumn>{children}</WebColumn> : children}
    </SafeAreaProvider>
  );
}

/** 브라우저 visualViewport 중 쓰는 부분(앱 tsconfig에 DOM 타입이 없다) */
interface VisualViewportLike {
  readonly height: number;
  readonly offsetTop?: number;
  readonly scale?: number;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}
interface BrowserWindowLike {
  readonly visualViewport?: VisualViewportLike | null;
  readonly innerHeight?: number;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

interface Viewport {
  height: number;
  offsetTop: number;
}

function browserWindow(): BrowserWindowLike {
  return globalThis as unknown as BrowserWindowLike;
}

/**
 * NFR-01·CHAT-05 지금 보이는 영역(키보드·주소창을 뺀 높이). 손가락으로 확대한 동안(scale ≠ 1)은 앞 값을 유지한다
 * (확대는 막지 않는다 — 원칙 3. 확대할 때마다 화면을 다시 배치하지 않게).
 */
function readViewport(prev: Viewport | null): Viewport | null {
  const w = browserWindow();
  const vv = w.visualViewport;
  if (vv && typeof vv.height === "number") {
    if (prev && typeof vv.scale === "number" && Math.abs(vv.scale - 1) > 0.01) return prev;
    return { height: vv.height, offsetTop: Math.max(0, vv.offsetTop ?? 0) };
  }
  if (typeof w.innerHeight === "number") return { height: w.innerHeight, offsetTop: 0 };
  return prev;
}

function useVisibleViewport(): Viewport | null {
  const [viewport, setViewport] = useState<Viewport | null>(() => readViewport(null));
  useEffect(() => {
    const update = () =>
      setViewport((prev) => {
        const next = readViewport(prev);
        if (prev && next && prev.height === next.height && prev.offsetTop === next.offsetTop)
          return prev;
        return next;
      });
    const w = browserWindow();
    const vv = w.visualViewport;
    // 키보드: visualViewport resize(아이폰 사파리는 창 높이를 바꾸지 않는다). 주소창·창 크기: window resize
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    w.addEventListener?.("resize", update);
    update();
    return () => {
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
      w.removeEventListener?.("resize", update);
    };
  }, []);
  return viewport;
}

function WebColumn({ children }: { children: ReactNode }) {
  const viewport = useVisibleViewport();
  const { width } = useWindowDimensions();
  const wide = width > sizes.webMaxWidth;
  return (
    <View
      style={[
        styles.backdrop,
        viewport
          ? {
              height: viewport.height,
              // 키보드가 뜨며 브라우저가 화면을 밀어 올리면(offsetTop) 한 단을 보이는 영역에 맞춘다
              transform: viewport.offsetTop > 0 ? [{ translateY: viewport.offsetTop }] : undefined,
            }
          : styles.fill,
      ]}
    >
      <View style={[styles.column, wide && styles.columnEdges]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  backdrop: {
    width: "100%",
    alignItems: "center",
    overflow: "hidden",
    backgroundColor: colors.webBackdrop,
  },
  column: {
    flex: 1,
    width: "100%",
    maxWidth: sizes.webMaxWidth,
    alignSelf: "center",
    backgroundColor: colors.surface,
  },
  // 창이 한 단보다 넓을 때만 한 단 양옆 1 line 선(design.md 2.7). 테두리는 안 너비를 줄이므로(영상 폭은
  // min(창 폭, web-max-width) − 좌우 여백으로 계산한다) 자리를 차지하지 않는 outline으로 바깥에 긋는다
  columnEdges: {
    outlineWidth: 1,
    outlineStyle: "solid",
    outlineColor: colors.line,
  },
});

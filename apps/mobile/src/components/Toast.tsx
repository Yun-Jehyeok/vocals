// Toast(docs/design.md 3장, #81): 짧은 완료 알림. ink 바탕 + 흰 글자 body 16 + check 20, 모서리 10, 여백 12/16.
// 좌우 20 안쪽, 하단 고정 영역(또는 탭바) 위 16. 2초 뒤 사라짐, 150ms 페이드('동작 줄이기'면 페이드 없음).
// Android accessibilityLiveRegion="polite", iOS announce. 실패에는 쓰지 않는다.
// 화면을 바꿔 넣은 뒤에도 보이도록(S-01 → S-04 "이미 수강 중인 트레이너예요") 앱 맨 위에 한 곳만 둔다.
import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { AccessibilityInfo, Animated, Platform, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radii, sizes, spacing, typography } from "../theme";
import { Icon } from "./Icon";

const SHOW_MS = 2000;
const FADE_MS = 150;
/** 하단 고정 영역(버튼 52 + 여백 12·12)이나 탭바(64) 위 16 */
const ABOVE_BOTTOM = sizes.buttonLg + spacing.space3 * 2 + spacing.space4;

/** aboveBar: 하단 고정 영역·탭바 위(기본). screenBottom: 하단 고정 영역이 없는 화면(C-07, #182) — 화면 아래 safe area 위 16 */
export type ToastPlacement = "aboveBar" | "screenBottom";

interface ToastValue {
  showToast: (text: string, options?: { placement?: ToastPlacement }) => void;
}

const ToastContext = createContext<ToastValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{
    id: number;
    text: string;
    placement: ToastPlacement;
  } | null>(null);
  const showToast = useCallback((text: string, options?: { placement?: ToastPlacement }) => {
    const placement = options?.placement ?? "aboveBar";
    setToast((prev) => ({ id: (prev?.id ?? 0) + 1, text, placement }));
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(text);
  }, []);
  const hide = useCallback(() => setToast(null), []);
  const value = useMemo(() => ({ showToast }), [showToast]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast ? (
        <ToastView key={toast.id} text={toast.text} placement={toast.placement} onDone={hide} />
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastValue {
  const value = useContext(ToastContext);
  if (!value) throw new Error("ToastProvider 안에서 써야 합니다");
  return value;
}

function ToastView({
  text,
  placement,
  onDone,
}: {
  text: string;
  placement: ToastPlacement;
  onDone: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [opacity] = useState(() => new Animated.Value(1));

  useEffect(() => {
    let active = true;
    let reduceMotion = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        reduceMotion = enabled;
      })
      .catch(() => undefined);
    const timer = setTimeout(() => {
      if (!active) return;
      if (reduceMotion) {
        onDone();
        return;
      }
      Animated.timing(opacity, {
        toValue: 0,
        duration: FADE_MS,
        useNativeDriver: true,
      }).start(() => {
        if (active) onDone();
      });
    }, SHOW_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [opacity, onDone]);

  return (
    <View
      pointerEvents="none"
      style={[
        styles.wrap,
        {
          bottom: insets.bottom + (placement === "screenBottom" ? spacing.space4 : ABOVE_BOTTOM),
        },
      ]}
    >
      <Animated.View
        accessibilityLiveRegion="polite"
        accessibilityRole="text"
        style={[styles.toast, { opacity }]}
      >
        <Icon name="check" size={20} color={colors.onPrimary} />
        <Text style={styles.text}>{text}</Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: spacing.screenX, right: spacing.screenX },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space2,
    backgroundColor: colors.ink,
    borderRadius: radii.radiusMd,
    paddingVertical: spacing.space3,
    paddingHorizontal: spacing.space4,
  },
  text: { ...typography.body, color: colors.onPrimary, flex: 1 },
});

// Skeleton(docs/design.md 3장·5장): skeleton 블록(모서리 6), 실제 내용과 같은 자리.
// 투명도 1 → 0.5 → 1, 1.2초 반복. '동작 줄이기' 설정이면 멈춘다. 스크린 리더에는 "불러오는 중" 하나만 읽힌다.
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import type { DimensionValue, StyleProp, ViewStyle } from "react-native";
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from "react-native";
import { colors, radii } from "../theme";

export const LOADING_LABEL = "불러오는 중";

export function SkeletonBlock({
  width = "100%",
  height,
  radius = radii.radiusSm,
  style,
}: {
  width?: DimensionValue;
  height: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View
      style={[{ width, height, borderRadius: radius, backgroundColor: colors.skeleton }, style]}
    />
  );
}

/** 스켈레톤 묶음. 안의 블록은 읽히지 않고 묶음 하나가 "불러오는 중"으로 읽힌다 */
export function Skeleton({
  children,
  style,
  label = LOADING_LABEL,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** 스크린 리더가 읽는 이름(기본 "불러오는 중"). C-07 알림 권한 확인은 "확인하는 중"(#182) */
  label?: string;
}) {
  const [opacity] = useState(() => new Animated.Value(1));
  const [reduceMotion, setReduceMotion] = useState(true);

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) setReduceMotion(enabled);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.5,
          duration: 600,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 600,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity, reduceMotion]);

  return (
    <Animated.View
      accessible
      accessibilityLabel={label}
      accessibilityRole="progressbar"
      style={[styles.group, { opacity }, style]}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 12 },
});

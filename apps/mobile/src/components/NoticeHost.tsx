// 화면 아래 짧은 알림("준비 중이에요" 등). 누를 때마다 한 줄씩 쌓이고 3초 뒤 사라진다.
// 화면 내용을 가리지 않게 탭바 위에 띄우고, 스크린 리더에는 바로 읽힌다(accessibilityLiveRegion).
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { subscribeNotice } from "../lib/preparing";
import { colors, radii, sizes, spacing, typography } from "../theme";

const VISIBLE_MS = 3000;

export function NoticeHost() {
  const insets = useSafeAreaInsets();
  const [notices, setNotices] = useState<{ id: number; text: string }[]>([]);
  const nextId = useRef(0);

  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const unsubscribe = subscribeNotice((text) => {
      const id = ++nextId.current;
      setNotices((list) => [...list, { id, text }]);
      AccessibilityInfo.announceForAccessibility(text);
      const timer = setTimeout(() => {
        timers.delete(timer);
        setNotices((list) => list.filter((n) => n.id !== id));
      }, VISIBLE_MS);
      timers.add(timer);
    });
    return () => {
      unsubscribe();
      for (const timer of timers) clearTimeout(timer);
    };
  }, []);

  if (notices.length === 0) return null;
  return (
    <View
      pointerEvents="none"
      style={[styles.host, { bottom: insets.bottom + sizes.tabBar + spacing.space3 }]}
    >
      {notices.map((notice) => (
        <View key={notice.id} accessibilityLiveRegion="polite" style={styles.notice}>
          <Text style={styles.text}>{notice.text}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: "absolute",
    left: spacing.screenX,
    right: spacing.screenX,
    gap: spacing.space2,
  },
  notice: {
    backgroundColor: colors.ink,
    borderRadius: radii.radiusMd,
    paddingVertical: spacing.space3,
    paddingHorizontal: spacing.space4,
  },
  text: { ...typography.body, color: colors.onPrimary },
});

// S-03 시작 완료 — 파일럿 링크(#81, PAY-05, PLT-03, 팀장 결정 2026-12-11 (5), design S-03 파일럿).
// 탭바·앱바 없음. 성공 원 → “수강을 시작했어요” → 트레이너 카드(‘일정 대기’ + 일정 안내) → 하단 [홈으로].
// 수강권 요약은 없다. 같은 상자에 단체 채팅방 안내 한 줄(#84 CHAT-03). [홈으로]와 기기 뒤로 가기는 학생 탭(S-04)으로 스택을 바꿔 넣는다.
import type { Href } from "expo-router";
import { Redirect, useRouter } from "expo-router";
import { useCallback, useEffect } from "react";
import { BackHandler, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button } from "../components/Button";
import { BottomActions } from "../components/Form";
import { Icon } from "../components/Icon";
import { Card } from "../components/Layout";
import { Avatar } from "../components/Media";
import { StatusBadge } from "../components/StatusBadge";
import { initials } from "../lib/format";
import { resetTo, useLinkJoin } from "../link/LinkJoin";
import { colors, radii, spacing, typography } from "../theme";

export function PilotStartedScreen() {
  const { joined } = useLinkJoin();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const goHome = useCallback(() => resetTo(router, "/home" as Href), [router]);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      goHome();
      return true;
    });
    return () => sub.remove();
  }, [goHome]);

  // 합류하지 않고 주소로만 열린 경우
  if (!joined) return <Redirect href="/" />;

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.space10 }]}
      >
        <View style={styles.hero}>
          <View style={styles.successCircle}>
            <Icon name="check" size={36} color={colors.successInk} />
          </View>
          <Text accessibilityRole="header" style={styles.title}>
            수강을 시작했어요
          </Text>
          <Text style={styles.lead}>이제 이 트레이너에게 레슨을 받을 수 있어요.</Text>
        </View>
        <Card>
          <View style={styles.trainer}>
            <Avatar imageUrl={joined.imageUrl} text={initials(joined.name, "end")} size={56} />
            <View style={styles.trainerMain}>
              <Text style={styles.name}>{joined.name}</Text>
              <Text style={styles.caption}>보컬 트레이너</Text>
            </View>
            <StatusBadge label="일정 대기" tone="warning" />
          </View>
          <View style={styles.waiting}>
            <View style={styles.waitingLine}>
              <Icon name="clock" size={20} color={colors.warningInk} />
              <Text style={styles.waitingText}>트레이너가 일정을 입력하면 알려 드려요</Text>
            </View>
            <View style={styles.waitingLine}>
              <Icon name="message-circle" size={20} color={colors.primaryPressed} />
              <Text style={styles.waitingText}>
                일정이 정해지면 트레이너의 단체 채팅방에도 들어가요
              </Text>
            </View>
          </View>
        </Card>
      </ScrollView>
      <BottomActions>
        <Button label="홈으로" onPress={goHome} />
      </BottomActions>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: {
    paddingHorizontal: spacing.screenX,
    gap: spacing.space8,
    paddingBottom: spacing.space8,
  },
  hero: { alignItems: "center", gap: spacing.space3 },
  successCircle: {
    width: 72,
    height: 72,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.successSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { ...typography.title1, color: colors.ink, textAlign: "center" },
  lead: { ...typography.body, color: colors.inkMuted, textAlign: "center" },
  trainer: { flexDirection: "row", alignItems: "center", gap: spacing.space3 },
  trainerMain: { flex: 1, gap: 2 },
  name: { ...typography.bodyStrong, color: colors.ink },
  caption: { ...typography.caption, color: colors.inkMuted },
  waiting: {
    gap: spacing.space2,
    backgroundColor: colors.surfaceSunken,
    borderRadius: radii.radiusMd,
    padding: spacing.space3,
  },
  waitingLine: { flexDirection: "row", alignItems: "flex-start", gap: spacing.space2 },
  waitingText: { ...typography.body, color: colors.ink, flex: 1 },
});

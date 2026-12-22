// 탈퇴한 계정이에요 (#169, AUTH-07, AUTH-08, 팀장 결정 2026-11-30 (1)·#169 T6, design “탈퇴한 계정이에요”).
// 탈퇴 계정(users.status = withdrawn)으로 로그인하면 역할 화면·“이 역할 화면은 준비 중” 대신 이 화면. T-02 거절과 같은 모양:
// 탭바·뒤로 가기 없음, 앱바 “vocals”. 원 64(user-x) + “탈퇴한 계정이에요” → 삭제 예정일 줄(user_account_records.purge_after,
// Asia/Seoul “YYYY년 M월 D일 (요일)”) → 문의처(EXPO_PUBLIC_SUPPORT_EMAIL 값 그대로) → 하단 [로그아웃](확인 창 없음).
// 삭제 예정일을 못 읽으면 그 줄 값 자리에 “확인하지 못했어요” + [다시 시도]. 화면 전체 오류로 바꾸지 않는다.
// [탈퇴하기]는 없다(보관 중 재가입·탈퇴 취소 없음, T6).
import { formatSeoulFullDate } from "@vocals/shared";
import { useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useAuth } from "../auth/AuthProvider";
import { AppBar } from "../components/AppBar";
import { Button } from "../components/Button";
import { BottomActions, InlineAlert } from "../components/Form";
import { Icon } from "../components/Icon";
import { readSupportEmail } from "../config";
import { loadMyPurgeAfter } from "../data/account";
import { useLoader } from "../lib/useLoader";
import { colors, radii, sizes, spacing, typography, withWeight } from "../theme";

export const WITHDRAWN_TITLE = "탈퇴한 계정이에요";

export function WithdrawnAccountScreen({ userId }: { userId: string }) {
  const { client, signOut } = useAuth();
  const email = readSupportEmail();
  const [signingOut, setSigningOut] = useState(false);
  const [failed, setFailed] = useState(false);
  const purge = useLoader(
    async () => {
      if (!client) throw new Error("no client");
      return loadMyPurgeAfter(client, userId);
    },
    `${Boolean(client)}:${userId}`,
  );

  const onSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    setFailed(false);
    let ok: boolean;
    try {
      ok = await signOut();
    } catch {
      ok = false;
    }
    // 성공하면 로그인 상태가 바뀌어 첫 화면 분기가 C-02로 바꿔 넣는다
    if (ok) return;
    setSigningOut(false);
    setFailed(true);
  };

  const purgeValue =
    purge.state.status === "ready" && purge.state.data
      ? formatSeoulFullDate(purge.state.data)
      : null;

  return (
    <View style={styles.screen}>
      <AppBar title="vocals" />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.icon}>
          <Icon name="user-x" size={28} color={colors.inkMuted} />
        </View>
        <Text accessibilityRole="header" style={styles.title}>
          {WITHDRAWN_TITLE}
        </Text>
        <Text style={styles.muted}>이 계정은 탈퇴해서 더 쓸 수 없어요.</Text>
        <View style={styles.card}>
          <Text style={styles.rowLabel}>삭제 예정일</Text>
          {purgeValue ? (
            <Text style={styles.rowValue}>{purgeValue}</Text>
          ) : purge.state.status === "loading" ? (
            <Text style={styles.rowMuted}>불러오는 중…</Text>
          ) : (
            <>
              <Text style={styles.rowMuted}>확인하지 못했어요</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="다시 시도"
                onPress={() => purge.reload()}
                style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
              >
                <Text style={styles.retryLabel}>다시 시도</Text>
              </Pressable>
            </>
          )}
        </View>
        <Text style={styles.muted}>궁금한 점은 아래 이메일로 문의해 주세요.</Text>
        {email ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`${email}로 메일 보내기`}
            onPress={() => void Linking.openURL(`mailto:${email}`).catch(() => undefined)}
            style={({ pressed }) => [styles.mail, pressed && styles.pressed]}
          >
            <Icon name="mail" size={20} color={colors.ink} />
            <Text style={styles.mailText}>{email}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
      <BottomActions>
        <View style={styles.actions}>
          {failed ? <InlineAlert text="로그아웃하지 못했어요. 다시 시도해 주세요." /> : null}
          <Button
            label="로그아웃"
            variant="secondary"
            busy={signingOut}
            onPress={() => void onSignOut()}
          />
        </View>
      </BottomActions>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: {
    alignItems: "center",
    gap: spacing.space3,
    paddingTop: 96,
    paddingHorizontal: spacing.screenX,
    paddingBottom: spacing.space6,
  },
  icon: {
    width: 64,
    height: 64,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.neutralSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { ...typography.title2, color: colors.ink, textAlign: "center" },
  muted: { ...typography.body, color: colors.inkMuted, textAlign: "center" },
  card: {
    alignSelf: "stretch",
    minHeight: sizes.touchMin,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space3,
    paddingVertical: spacing.space3,
    paddingHorizontal: spacing.space4,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.radiusLg,
  },
  rowLabel: { ...typography.caption, color: colors.inkMuted, width: 88 },
  rowValue: { ...typography.body, color: colors.ink, flex: 1 },
  rowMuted: { ...typography.body, color: colors.inkMuted, flex: 1 },
  retry: { minHeight: sizes.buttonMd, justifyContent: "center", paddingHorizontal: spacing.space2 },
  retryLabel: { ...withWeight(typography.body, "700"), color: colors.primary },
  mail: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space2,
    minHeight: 48,
    paddingHorizontal: spacing.space4,
    borderRadius: radii.radiusMd,
    borderWidth: 1,
    borderColor: colors.lineControl,
  },
  mailText: { ...typography.bodyStrong, color: colors.ink },
  actions: { gap: spacing.space3 },
  pressed: { opacity: 0.85 },
});

// 운영자, 프로필이 없는 트레이너로 로그인했을 때(#63 결정 1, #71 결정 3, #79 B3): "이 역할 화면은 준비 중" 자리 표시 + 로그아웃.
// 탈퇴 계정은 #169부터 WithdrawnAccountScreen("탈퇴한 계정이에요")으로 간다.
// 승인 전·거절 트레이너는 #79부터 T-02로 간다. 역할 탭은 개발 모드 "탭 미리보기"로만 연다(2026-11-23 결정).
import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, Text } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../auth/AuthProvider";
import { Button } from "../components/Button";
import { StateView } from "../components/StateView";
import { colors, spacing, typography } from "../theme";

export function RolePendingScreen() {
  const { signOut } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [signingOut, setSigningOut] = useState(false);
  const [failed, setFailed] = useState(false);

  const onSignOut = async () => {
    setSigningOut(true);
    setFailed(false);
    const ok = await signOut();
    if (!ok) {
      setSigningOut(false);
      setFailed(true);
    }
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{
        paddingTop: insets.top,
        paddingBottom: insets.bottom + spacing.space6,
      }}
    >
      <StateView
        icon="clock"
        tone="primary"
        title="이 역할 화면은 준비 중이에요"
        description="지금은 이 계정으로 쓸 수 있는 화면이 없어요. 준비되면 여기서 이어서 쓸 수 있어요."
      >
        {failed ? (
          <Text accessibilityRole="alert" style={styles.error}>
            로그아웃하지 못했어요. 다시 시도해 주세요.
          </Text>
        ) : null}
        <Button label="로그아웃" variant="secondary" disabled={signingOut} onPress={onSignOut} />
        {__DEV__ ? (
          <Button label="탭 미리보기" variant="text" onPress={() => router.push("/tab-preview")} />
        ) : null}
      </StateView>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  error: { ...typography.body, color: colors.dangerInk, textAlign: "center" },
});

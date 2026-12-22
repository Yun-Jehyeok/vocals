// [탈퇴하기] 진입(#169, AUTH-07, design “[탈퇴하기] 진입”). 누르면 확인 창 없이 C-08을 쌓는다(여기서는 아무것도 지우지 않는다).
// - block: S-19·T-23 [로그아웃] 바로 아래, T-02 거절 하단 [로그아웃] 아래. Button danger-text(user-x 20 + body 16/500 danger-ink, 48 꽉 채움).
// - inline: T-02 승인 전 [로그아웃] text 버튼 옆. 같은 크기 text 버튼(label 14/500 danger-ink, 아이콘 없음, 터치 48).
// 로그아웃하는 중에는 disabled. 접근성 이름은 정확히 “탈퇴하기”.
import type { Href } from "expo-router";
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, Text } from "react-native";
import { Button } from "../../components/Button";
import { markUserRequest } from "../../lib/loadingClock";
import { colors, radii, sizes, spacing, typography } from "../../theme";
import { WITHDRAW_LABEL, WITHDRAW_PATH } from "../WithdrawScreen";

export function WithdrawEntryButton({
  disabled = false,
  variant = "block",
}: {
  disabled?: boolean;
  variant?: "block" | "inline";
}) {
  const router = useRouter();
  const open = () => {
    markUserRequest();
    router.push(WITHDRAW_PATH as Href);
  };
  if (variant === "inline")
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={WITHDRAW_LABEL}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={open}
        style={({ pressed }) => [styles.inline, pressed && !disabled && styles.pressed]}
      >
        <Text style={[styles.inlineLabel, disabled && styles.disabledLabel]}>{WITHDRAW_LABEL}</Text>
      </Pressable>
    );
  return (
    <Button
      label={WITHDRAW_LABEL}
      variant="danger-text"
      size="md"
      icon="user-x"
      disabled={disabled}
      onPress={open}
    />
  );
}

const styles = StyleSheet.create({
  inline: {
    minHeight: sizes.buttonMd,
    justifyContent: "center",
    paddingHorizontal: spacing.space4,
    borderRadius: radii.radiusMd,
  },
  inlineLabel: { ...typography.label, color: colors.dangerInk },
  disabledLabel: { color: colors.inkDisabled },
  pressed: { backgroundColor: colors.dangerSoft },
});

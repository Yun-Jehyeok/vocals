// Button(docs/design.md 3장): primary(화면당 하나) · secondary · text. 높이 52(lg)/48(md), 모서리 10, 글자 body-strong.
// 누르면 primary는 primary-pressed, 나머지는 투명도 0.85(5장 누름 피드백).
// #169: danger(되돌릴 수 없는 행동의 실행 버튼, danger 바탕 + on-primary 글자, 누르면 danger-ink) ·
// danger-text(위험한 화면 진입, 바탕 없음 + body 16/500 danger-ink, 누르면 danger-soft 바탕).
import { ActivityIndicator, Pressable, StyleSheet, Text } from "react-native";
import { colors, radii, sizes, spacing, typography, withWeight } from "../theme";
import type { IconName } from "./Icon";
import { Icon } from "./Icon";

export type ButtonVariant = "primary" | "secondary" | "text" | "danger" | "danger-text";

interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: "lg" | "md";
  disabled?: boolean;
  /** 저장 중: 스피너 + 누를 수 없음(design 5장 로딩 중 버튼) */
  busy?: boolean;
  /** 보이는 글자와 다른 읽기 이름(예: 저장 중 "등록하는 중"이어도 버튼 이름은 "등록") */
  accessibilityLabel?: string;
  /** 글자 앞 아이콘 20(#81 [링크 복사] copy, [공유하기] share, [다시 시도] refresh). 읽기 이름은 글자 그대로 */
  icon?: IconName;
}

export function Button({
  label,
  onPress,
  variant = "primary",
  size = "lg",
  disabled: disabledProp = false,
  busy = false,
  accessibilityLabel,
  icon,
}: ButtonProps) {
  const disabled = disabledProp || busy;
  const labelColor = disabled ? colors.inkDisabled : labelColors[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (icon ? label : undefined)}
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        { minHeight: size === "lg" ? sizes.buttonLg : sizes.buttonMd },
        disabled ? styles.disabled : containerStyles[variant],
        pressed && !disabled && pressedStyles[variant],
      ]}
    >
      {busy ? (
        <ActivityIndicator color={colors.inkDisabled} />
      ) : icon ? (
        <Icon name={icon} size={20} color={labelColor} />
      ) : null}
      <Text
        style={[
          styles.label,
          variant === "danger-text" && styles.dangerTextLabel,
          { color: labelColor },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const labelColors: Record<ButtonVariant, string> = {
  primary: colors.onPrimary,
  secondary: colors.ink,
  text: colors.primary,
  danger: colors.onPrimary,
  "danger-text": colors.dangerInk,
};

const styles = StyleSheet.create({
  base: {
    flexDirection: "row",
    gap: spacing.space2,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.radiusMd,
    paddingHorizontal: spacing.space4,
    paddingVertical: spacing.space2,
  },
  label: { ...typography.bodyStrong, textAlign: "center" },
  dangerTextLabel: withWeight(typography.body, "500"),
  disabled: { backgroundColor: colors.surfaceSunken, borderWidth: 1, borderColor: colors.line },
});

const containerStyles = StyleSheet.create({
  primary: { backgroundColor: colors.primary },
  secondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.lineControl },
  text: { backgroundColor: "transparent" },
  danger: { backgroundColor: colors.danger },
  "danger-text": { backgroundColor: "transparent" },
});

const pressedStyles = StyleSheet.create({
  primary: { backgroundColor: colors.primaryPressed },
  secondary: { opacity: 0.85 },
  text: { opacity: 0.85 },
  danger: { backgroundColor: colors.dangerInk },
  "danger-text": { backgroundColor: colors.dangerSoft },
});

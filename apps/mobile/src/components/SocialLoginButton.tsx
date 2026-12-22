// SocialLoginButton(docs/design.md 3장, C-02 아트보드): 높이 52 꽉 채움, 모서리 10.
// 카카오(#56): kakao-bg/kakao-ink, 글자 body-strong. 공식 로고 자리(20×20)는 로고 파일이 들어오면 채운다(design 5장).
// Apple(#163, design 3장 Apple 변형 = Apple HIG 맞춤 버튼): apple-bg/흰 글자 title-1 "Apple로 계속하기",
//   공식 흰 로고 파일(높이 52·너비는 파일 비율)을 글자 앞에 여백·gap 없이. 테두리 0, 위아래 여백 0, 좌우 16.
//   다른 로그인 중 disabled는 색을 바꾸지 않고 버튼 전체 opacity 0.4.
// 로딩은 누른 버튼 안에 스피너 + "로그인하는 중…"(C-02 로딩, Apple은 로고 대신 흰 스피너).
import { ActivityIndicator, Image, Pressable, StyleSheet, Text } from "react-native";
import { colors, radii, sizes, spacing, typography } from "../theme";
import { APPLE_LOGO } from "./appleLogo";

const PROVIDERS = {
  kakao: { label: "카카오로 시작하기", background: colors.kakaoBg, ink: colors.kakaoInk },
  apple: { label: "Apple로 계속하기", background: colors.appleBg, ink: colors.onPrimary },
} as const;

const LOADING_LABEL = "로그인하는 중…";

interface SocialLoginButtonProps {
  provider: keyof typeof PROVIDERS;
  onPress: () => void;
  loading?: boolean;
  /** 다른 로그인이 진행 중일 때 누를 수 없음(#124 테스트 전용 로그인, #163 카카오·Apple 서로) */
  disabled?: boolean;
}

export function SocialLoginButton({
  provider,
  onPress,
  loading = false,
  disabled = false,
}: SocialLoginButtonProps) {
  const { label, background, ink } = PROVIDERS[provider];
  const off = loading || disabled;
  if (provider === "apple")
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ busy: loading, disabled: off }}
        disabled={off}
        onPress={onPress}
        style={({ pressed }) => [
          styles.apple,
          { backgroundColor: background },
          loading && styles.appleLoading,
          disabled && !loading && styles.appleDisabled,
          pressed && styles.pressed,
        ]}
      >
        {loading ? (
          <ActivityIndicator accessibilityLabel="불러오는 중" color={ink} size="small" />
        ) : APPLE_LOGO ? (
          <Image
            accessible={false}
            source={APPLE_LOGO.source}
            style={{ width: APPLE_LOGO.width, height: sizes.buttonLg }}
          />
        ) : null}
        <Text style={[loading ? styles.label : styles.appleLabel, { color: ink }]}>
          {loading ? LOADING_LABEL : label}
        </Text>
      </Pressable>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy: loading, disabled: off }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: background, borderColor: background },
        pressed && styles.pressed,
      ]}
    >
      {loading ? (
        <ActivityIndicator accessibilityLabel="불러오는 중" color={ink} size="small" />
      ) : null}
      <Text style={[styles.label, { color: ink }]}>{loading ? LOADING_LABEL : label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.space2,
    minHeight: sizes.buttonLg,
    width: "100%",
    borderRadius: radii.radiusMd,
    borderWidth: 1,
    paddingHorizontal: spacing.space4,
    paddingVertical: spacing.space2,
  },
  label: { ...typography.bodyStrong, textAlign: "center" },
  pressed: { opacity: 0.85 },
  // Apple 변형: 로고 파일 안에 위아래·글자 쪽 여백이 있으므로 테두리·위아래 여백·gap을 두지 않는다
  apple: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 0,
    minHeight: sizes.buttonLg,
    width: "100%",
    borderRadius: radii.radiusMd,
    borderWidth: 0,
    paddingHorizontal: spacing.space4,
    paddingVertical: 0,
  },
  // 로딩은 카카오와 같은 스피너·글자 사이
  appleLoading: { gap: spacing.space2 },
  appleDisabled: { opacity: 0.4 },
  appleLabel: { ...typography.title1 },
});

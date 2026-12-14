// 입력 화면 부품(docs/design.md 3장, #79): TextField · ChoiceCard · InlineAlert · SwitchRow · AvatarPicker · BottomActions.
import type { ReactNode } from "react";
import type { KeyboardTypeOptions, TextInputProps } from "react-native";
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radii, shadows, spacing, typography, withWeight } from "../theme";
import type { IconName } from "./Icon";
import { Icon } from "./Icon";
import { inputTextStyle } from "./inputText";

/** 글자 수 "7/12", 천 단위 쉼표(“37/1,000”) */
function counterText(length: number, max: number): string {
  return `${length.toLocaleString("ko-KR")}/${max.toLocaleString("ko-KR")}`;
}

/**
 * TextField: 라벨(label 굵게) + 상자 52·모서리 10·글자 16 + 도움말/오류(caption).
 * 테두리 1 line-control → 값 있음 2 primary → 오류 2 danger. 여러 줄은 최소 높이 120.
 * 글자 수 제한 칸은 도움말 줄 오른쪽에 “7/12”(넘으면 danger-ink). 오류 글자는 스크린 리더가 바로 읽는다(alert).
 */
export function TextField({
  label,
  value,
  onChangeText,
  onBlur,
  placeholder,
  helper,
  error,
  max,
  multiline = false,
  editable = true,
  keyboardType,
  secureTextEntry,
  autoCapitalize,
  autoCorrect,
  unit,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  helper?: string;
  error?: string | null;
  /** 글자 수 제한(코드 포인트로 센다) */
  max?: number;
  multiline?: boolean;
  editable?: boolean;
  keyboardType?: KeyboardTypeOptions;
  /** 가림 입력(#124 C-02 비밀번호) */
  secureTextEntry?: boolean;
  /** 자동 대문자(#124 C-02 이메일 "none") */
  autoCapitalize?: TextInputProps["autoCapitalize"];
  /** 자동 수정(#124 C-02 이메일 false) */
  autoCorrect?: boolean;
  /** 상자 오른쪽 단위 글자(ink-muted, #82 T-09 “회”·“분”). 읽기 이름에는 넣지 않는다 */
  unit?: string;
}) {
  const length = Array.from(value).length;
  const input = (
    <TextInput
      accessibilityLabel={label}
      accessibilityState={{ disabled: !editable }}
      value={value}
      onChangeText={onChangeText}
      onBlur={onBlur}
      placeholder={placeholder}
      placeholderTextColor={colors.inkMuted}
      multiline={multiline}
      editable={editable}
      keyboardType={keyboardType}
      secureTextEntry={secureTextEntry}
      autoCapitalize={autoCapitalize}
      autoCorrect={autoCorrect}
      textAlignVertical={multiline ? "top" : "center"}
      style={[
        styles.input,
        multiline && styles.inputMultiline,
        value.length > 0 && styles.inputFilled,
        error ? styles.inputError : null,
        !editable && styles.inputDisabled,
        unit ? styles.inputWithUnit : null,
        inputTextStyle(multiline),
      ]}
    />
  );
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {unit ? (
        <View>
          {input}
          <Text importantForAccessibility="no" accessibilityElementsHidden style={styles.unit}>
            {unit}
          </Text>
        </View>
      ) : (
        input
      )}
      {error || helper || max !== undefined ? (
        <View style={styles.helperRow}>
          {error ? (
            <Text accessibilityRole="alert" style={[styles.helper, styles.errorText]}>
              {error}
            </Text>
          ) : (
            <Text style={styles.helper}>{helper ?? ""}</Text>
          )}
          {max !== undefined ? (
            <Text style={[styles.counter, length > max && styles.errorText]}>
              {counterText(length, max)}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** ChoiceCard: 큰 라디오 카드. 아이콘 원 48 + 제목 title-2 + 설명 body. 꺼짐 1 line-control, 켜짐 2 primary + primary-soft */
export function ChoiceCard({
  icon,
  title,
  description,
  selected,
  disabled = false,
  onPress,
}: {
  icon: IconName;
  title: string;
  description?: string;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.choice,
        selected ? styles.choiceOn : styles.choiceOff,
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.choiceIcon, selected && styles.choiceIconOn]}>
        <Icon name={icon} color={colors.primaryPressed} />
      </View>
      <View style={styles.choiceText}>
        <Text style={styles.choiceTitle}>{title}</Text>
        {description ? <Text style={styles.choiceDescription}>{description}</Text> : null}
      </View>
      <View style={[styles.radio, selected && styles.radioOn]}>
        {selected ? <View style={styles.radioDot} /> : null}
      </View>
    </Pressable>
  );
}

/**
 * InlineAlert: 입력 화면 위쪽 실패 안내. danger-soft, 모서리 10, 여백 12/16, alert 20 + body danger-ink.
 * roleOn "text"면 alert 역할을 글자에만 둔다(장식 아이콘을 뺀 글자만 안내로 읽힘, #124 C-02 테스트 전용 로그인).
 */
export function InlineAlert({ text, roleOn = "box" }: { text: string; roleOn?: "box" | "text" }) {
  if (roleOn === "text")
    return (
      <View style={styles.alert}>
        <Icon name="alert-circle" size={20} color={colors.dangerInk} />
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
          style={styles.alertText}
        >
          {text}
        </Text>
      </View>
    );
  return (
    <View
      accessible
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={styles.alert}
    >
      <Icon name="alert-circle" size={20} color={colors.dangerInk} />
      <Text style={styles.alertText}>{text}</Text>
    </View>
  );
}

/**
 * SwitchRow: 켜고 끄는 줄. 최소 높이 56, surface + 1 line + 모서리 16. 제목 body-strong + 설명 caption + 스위치.
 * 줄 전체가 스위치 하나로 읽히고 눌린다(accessibilityRole switch). 안의 RN Switch는 모양이고 따로 읽히지 않는다.
 */
export function SwitchRow({
  title,
  description,
  value,
  disabled = false,
  onValueChange,
}: {
  title: string;
  description?: string;
  value: boolean;
  disabled?: boolean;
  onValueChange: (value: boolean) => void;
}) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={title}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onValueChange(!value)}
      style={({ pressed }) => [styles.switchRow, pressed && styles.pressed]}
    >
      <View style={styles.choiceText}>
        <Text style={styles.switchTitle}>{title}</Text>
        {description ? <Text style={styles.helper}>{description}</Text> : null}
      </View>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Switch
          accessible={false}
          value={value}
          disabled={disabled}
          onValueChange={onValueChange}
          trackColor={{ true: colors.primary, false: colors.lineControl }}
          thumbColor={colors.surface}
        />
      </View>
    </Pressable>
  );
}

/**
 * AvatarPicker: 원 96, 사진 없음 neutral-soft + user 40, 오른쪽 아래 카메라 배지 36, 아래 caption.
 * 올리는 중에는 원 위 scrim + 흰 스피너 28, busy.
 */
export function AvatarPicker({
  imageUrl,
  uploading,
  disabled = false,
  emptyCaption,
  onPress,
}: {
  imageUrl: string | null;
  uploading: boolean;
  disabled?: boolean;
  /** 사진이 없을 때 caption(C-05 “사진은 고르지 않아도 돼요.”) */
  emptyCaption?: string;
  onPress: () => void;
}) {
  const label = imageUrl ? "프로필 사진 바꾸기" : "프로필 사진 고르기";
  const caption = uploading
    ? "사진 올리는 중…"
    : imageUrl
      ? "눌러서 사진 바꾸기"
      : (emptyCaption ?? "눌러서 사진 고르기");
  return (
    <View style={styles.avatarWrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ busy: uploading, disabled: disabled || uploading }}
        disabled={disabled || uploading}
        onPress={onPress}
        style={({ pressed }) => [styles.avatar, pressed && styles.pressed]}
      >
        {imageUrl ? (
          <Image
            source={{ uri: imageUrl }}
            style={styles.avatarImage}
            accessibilityIgnoresInvertColors
          />
        ) : (
          <Icon name="user" size={40} color={colors.inkMuted} />
        )}
        {uploading ? (
          <View style={styles.avatarScrim}>
            <ActivityIndicator size={28} color={colors.surface} />
          </View>
        ) : null}
        <View style={styles.cameraBadge}>
          <Icon name="camera" size={18} color={colors.ink} />
        </View>
      </Pressable>
      <Text style={styles.helper}>{caption}</Text>
    </View>
  );
}

/** 하단 고정 버튼 영역(bottom bar): surface + 위 테두리 + 그림자, 여백 12/20 + safe area */
export function BottomActions({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bottom, { paddingBottom: spacing.space3 + insets.bottom }]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing.space2 },
  label: { ...withWeight(typography.label, "700"), color: colors.ink },
  input: {
    ...typography.body,
    color: colors.ink,
    minHeight: 52,
    borderRadius: radii.radiusMd,
    borderWidth: 1,
    borderColor: colors.lineControl,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.space4,
  },
  inputMultiline: { minHeight: 120, paddingVertical: spacing.space3 },
  inputFilled: { borderWidth: 2, borderColor: colors.primary },
  inputError: { borderWidth: 2, borderColor: colors.danger },
  inputDisabled: { backgroundColor: colors.surfaceSunken },
  inputWithUnit: { paddingRight: spacing.space4 + 24 },
  unit: {
    ...typography.body,
    color: colors.inkMuted,
    position: "absolute",
    right: spacing.space4,
    top: 0,
    bottom: 0,
    textAlignVertical: "center",
    lineHeight: 52,
  },
  helperRow: { flexDirection: "row", gap: spacing.space3, alignItems: "flex-start" },
  helper: { ...typography.caption, color: colors.inkMuted, flex: 1 },
  counter: { ...typography.caption, color: colors.inkMuted },
  errorText: { color: colors.dangerInk },
  choice: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space4,
    padding: spacing.space4,
    borderRadius: radii.radiusLg,
  },
  choiceOff: { borderWidth: 1, borderColor: colors.lineControl, backgroundColor: colors.surface },
  choiceOn: { borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.primarySoft },
  choiceIcon: {
    width: 48,
    height: 48,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  choiceIconOn: { backgroundColor: colors.surface },
  choiceText: { flex: 1, gap: spacing.space1 },
  choiceTitle: { ...typography.title2, color: colors.ink },
  choiceDescription: { ...typography.body, color: colors.inkMuted },
  radio: {
    width: 22,
    height: 22,
    borderRadius: radii.radiusFull,
    borderWidth: 2,
    borderColor: colors.lineControl,
    alignItems: "center",
    justifyContent: "center",
  },
  radioOn: { borderColor: colors.primary },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.primary,
  },
  pressed: { opacity: 0.85 },
  alert: {
    flexDirection: "row",
    gap: spacing.space2,
    alignItems: "flex-start",
    backgroundColor: colors.dangerSoft,
    borderRadius: radii.radiusMd,
    paddingVertical: spacing.space3,
    paddingHorizontal: spacing.space4,
  },
  alertText: { ...typography.body, color: colors.dangerInk, flex: 1 },
  switchRow: {
    minHeight: 56,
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
  switchTitle: { ...typography.bodyStrong, color: colors.ink },
  avatarWrap: { alignItems: "center", gap: spacing.space2 },
  avatar: {
    width: 96,
    height: 96,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.neutralSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarImage: { width: 96, height: 96, borderRadius: radii.radiusFull },
  avatarScrim: {
    ...StyleSheet.absoluteFill,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.scrim,
    alignItems: "center",
    justifyContent: "center",
  },
  cameraBadge: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 36,
    height: 36,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.lineControl,
    alignItems: "center",
    justifyContent: "center",
  },
  bottom: {
    gap: spacing.space2,
    paddingTop: spacing.space3,
    paddingHorizontal: spacing.screenX,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    ...shadows.shadowBottomBar,
  },
});

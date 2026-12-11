// FilterChip·SegmentedControl(docs/design.md 3장, #54).
// FilterChip: 높이 40(hitSlop 4), 모서리 full, label 14. 꺼짐 surface + line-control 테두리,
// 켜짐 primary-soft + primary 테두리 + 굵게. 시트 여는 칩은 chevron-down과 고른 값.
// SegmentedControl: 바탕 neutral-soft, 안 여백 4, 선택지 높이 40·모서리 8, 선택은 surface + 굵게.
import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors, radii, spacing, typography, withWeight } from "../theme";
import { Icon } from "./Icon";

export function FilterChip({
  label,
  selected,
  onPress,
  opensSheet = false,
  showCheck = false,
  disabled = false,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  opensSheet?: boolean;
  /** 켜지면 앞에 check 16(T-03 장르 칩, #79) */
  showCheck?: boolean;
  /** 저장 중에는 그대로 보이되 누를 수 없다(#79 상태 전환) */
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        selected ? styles.chipOn : styles.chipOff,
        pressed && styles.pressed,
      ]}
    >
      {showCheck && selected ? <Icon name="check" size={16} color={colors.primary} /> : null}
      <Text style={[styles.chipLabel, selected && styles.chipLabelOn]}>{label}</Text>
      {opensSheet ? (
        <Icon name="chevron-down" size={16} color={selected ? colors.primary : colors.inkMuted} />
      ) : null}
    </Pressable>
  );
}

export function SegmentedControl<K extends string>({
  options,
  selectedKey,
  onSelect,
}: {
  options: readonly { key: K; label: string }[];
  selectedKey: K;
  onSelect: (key: K) => void;
}) {
  return (
    <View accessibilityRole="tablist" style={styles.segmented}>
      {options.map((option) => {
        const selected = option.key === selectedKey;
        return (
          <Pressable
            key={option.key}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onSelect(option.key)}
            style={[styles.segment, selected && styles.segmentOn]}
          >
            <Text style={[styles.segmentLabel, selected && styles.segmentLabelOn]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space1,
    paddingHorizontal: spacing.space3,
    borderRadius: radii.radiusFull,
    borderWidth: 1,
  },
  chipOff: { backgroundColor: colors.surface, borderColor: colors.lineControl },
  chipOn: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chipLabel: { ...typography.label, color: colors.ink },
  chipLabelOn: { ...withWeight(typography.label, "700"), color: colors.primaryPressed },
  pressed: { opacity: 0.85 },
  segmented: {
    flexDirection: "row",
    backgroundColor: colors.neutralSoft,
    borderRadius: radii.radiusMd,
    padding: spacing.space1,
    gap: spacing.space1,
  },
  segment: {
    flex: 1,
    minHeight: 40,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentOn: { backgroundColor: colors.surface },
  segmentLabel: { ...typography.label, color: colors.inkMuted },
  segmentLabelOn: { ...withWeight(typography.label, "700"), color: colors.ink },
});

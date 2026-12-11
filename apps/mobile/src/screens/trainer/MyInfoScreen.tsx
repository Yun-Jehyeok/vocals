// T-23 내 정보 — #81 최소(TRN-02, 팀장 결정 2026-12-11 (7), design T-23).
// 머리: 사진 56 + 이름(title-1) + caption “트레이너”(누르는 동작 없음).
// 묶음 셋: 레슨 — 프로필 편집 · 레슨 상품 · 링크 공유 / 학생과 정산 — 받은 후기 · 정산 계좌 · 정산 내역 / 앱 — 설정.
// [링크 공유]만 T-05로 가고, 나머지 줄은 "준비 중이에요" 안내만 띄우고 T-23에 남는다. 링크 글자는 여기 보이지 않는다.
import type { Href } from "expo-router";
import { useRouter } from "expo-router";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTrainer } from "../../account/AccountProvider";
import type { IconName } from "../../components/Icon";
import { Icon } from "../../components/Icon";
import { Avatar } from "../../components/Media";
import { initials } from "../../lib/format";
import { markUserRequest } from "../../lib/loadingClock";
import { colors, radii, sizes, spacing, typography, withWeight } from "../../theme";

/** T-05 프로필 링크 공유 주소 */
export const LINK_SHARE_PATH = "/link-share";

interface Row {
  label: string;
  icon: IconName;
  /** 없으면 "준비 중이에요" 안내 */
  href?: string;
}

const GROUPS: { title: string; rows: Row[] }[] = [
  {
    title: "레슨",
    rows: [
      { label: "프로필 편집", icon: "edit-2" },
      { label: "레슨 상품", icon: "music" },
      { label: "링크 공유", icon: "link", href: LINK_SHARE_PATH },
    ],
  },
  {
    title: "학생과 정산",
    rows: [
      { label: "받은 후기", icon: "message-square" },
      { label: "정산 계좌", icon: "credit-card" },
      { label: "정산 내역", icon: "file-text" },
    ],
  },
  { title: "앱", rows: [{ label: "설정", icon: "settings" }] },
];

function showMenuPreparing() {
  Alert.alert("준비 중이에요", "이 메뉴는 아직 열리지 않았어요.");
}

export function MyInfoScreen() {
  const trainer = useTrainer();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  if (!trainer) return null;

  const onRow = (row: Row) => {
    if (!row.href) {
      showMenuPreparing();
      return;
    }
    markUserRequest();
    router.push(row.href as Href);
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + spacing.space6, paddingBottom: spacing.space8 },
      ]}
    >
      <View style={styles.header}>
        <Avatar
          imageUrl={trainer.me.profile_image_url}
          text={initials(trainer.name, "end")}
          size={56}
        />
        <View style={styles.headerMain}>
          <Text accessibilityRole="header" style={styles.name}>
            {trainer.name}
          </Text>
          <Text style={styles.caption}>트레이너</Text>
        </View>
      </View>
      {GROUPS.map((group) => (
        <View key={group.title} style={styles.group}>
          <Text style={styles.groupTitle}>{group.title}</Text>
          <View style={styles.card}>
            {group.rows.map((row, i) => (
              <Pressable
                key={row.label}
                accessibilityRole="button"
                accessibilityLabel={row.label}
                onPress={() => onRow(row)}
                style={({ pressed }) => [
                  styles.row,
                  i > 0 && styles.divider,
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.iconCircle}>
                  <Icon name={row.icon} size={20} color={colors.ink} />
                </View>
                <Text style={styles.rowLabel}>{row.label}</Text>
                <Icon name="chevron-right" color={colors.lineControl} />
              </Pressable>
            ))}
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceSunken },
  content: { paddingHorizontal: spacing.screenX, gap: spacing.space6 },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.space4 },
  headerMain: { flex: 1, gap: 2 },
  name: { ...typography.title1, color: colors.ink },
  caption: { ...typography.caption, color: colors.inkMuted },
  group: { gap: spacing.space2 },
  groupTitle: { ...withWeight(typography.label, "500"), color: colors.inkMuted },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.radiusLg,
    overflow: "hidden",
  },
  row: {
    minHeight: sizes.listItemMin,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space3,
    paddingVertical: spacing.space3,
    paddingHorizontal: spacing.space4,
  },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  pressed: { opacity: 0.85 },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.surfaceSunken,
    alignItems: "center",
    justifyContent: "center",
  },
  rowLabel: { ...typography.bodyStrong, color: colors.ink, flex: 1 },
});

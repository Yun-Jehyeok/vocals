// 내 정보 화면 틀 — T-23(#81 최소)·S-19(#134 최소)가 같이 쓴다(design S-19 "T-23과 같은 컴포넌트·같은 모양").
// 머리: 사진 56 + 이름(title-1) + caption(역할, 누르는 동작 없음).
// 묶음(묶음 제목 label ink-muted, 카드 안 ListItem 64, 아이콘 원 40 surface-sunken + 이름 body-strong + chevron-right).
// 줄마다 role button, 이름은 줄 글자 그대로. 앱 묶음 아래(사이 24)에 [로그아웃](#134), 그 바로 아래(사이 12)에
// [탈퇴하기](#169, danger-text, 로그아웃하는 중에는 disabled).
// 다른 화면(프로필 수정·T-03, #142)에서 돌아와 포커스를 받으면 내 정보를 조용히 다시 읽어 머리 사진·이름을 바꾼다
// (design 5장 #142 프로필 수정 흐름). 처음 열 때는 로그인 뒤 갈 화면을 정하며 이미 읽었으므로 다시 읽지 않는다.
// 다시 읽기가 실패하면 화면을 바꾸지 않고 머리 자리에만 한 줄 "이 부분을 불러오지 못했어요" + [다시 시도]
// (design S-19 오류, T-23도 같음). 줄·[로그아웃]·탭바는 그대로다.
import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAccount } from "../../account/AccountProvider";
import type { IconName } from "../../components/Icon";
import { Icon } from "../../components/Icon";
import { Avatar } from "../../components/Media";
import { colors, radii, sizes, spacing, typography, withWeight } from "../../theme";
import { LogoutButton } from "./LogoutButton";
import { WithdrawEntryButton } from "./WithdrawEntryButton";

export interface MyInfoRow {
  label: string;
  icon: IconName;
  /** 없으면 "준비 중이에요" 안내만 */
  onPress?: () => void;
}

export interface MyInfoGroup {
  title: string;
  rows: MyInfoRow[];
}

/** 아직 열리지 않은 줄(T-23·S-19 같은 문구) */
export function showMenuPreparing() {
  Alert.alert("준비 중이에요", "이 메뉴는 아직 열리지 않았어요.");
}

export function MyInfoView({
  name,
  caption,
  imageUrl,
  fallback,
  groups,
}: {
  name: string;
  caption: string;
  imageUrl: string | null;
  /** 사진이 없을 때: initials 글자(T-23) 또는 user 아이콘 기본 모양(S-19) */
  fallback: { kind: "initials"; text: string } | { kind: "icon" };
  groups: MyInfoGroup[];
}) {
  const insets = useSafeAreaInsets();
  const { revalidate, revalidateFailed } = useAccount();
  const [loggingOut, setLoggingOut] = useState(false);
  useRefreshOnReturn(revalidate);
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + spacing.space6, paddingBottom: spacing.space8 },
      ]}
    >
      {revalidateFailed ? (
        <HeaderError onRetry={revalidate} />
      ) : (
        <View style={styles.header}>
          {imageUrl || fallback.kind === "initials" ? (
            <Avatar
              imageUrl={imageUrl}
              text={fallback.kind === "initials" ? fallback.text : ""}
              size={56}
            />
          ) : (
            <DefaultPhoto />
          )}
          <View style={styles.headerMain}>
            <Text accessibilityRole="header" style={styles.name}>
              {name}
            </Text>
            <Text style={styles.caption}>{caption}</Text>
          </View>
        </View>
      )}
      {groups.map((group) => (
        <View key={group.title} style={styles.group}>
          <Text style={styles.groupTitle}>{group.title}</Text>
          <View style={styles.card}>
            {group.rows.map((row, i) => (
              <Pressable
                key={row.label}
                accessibilityRole="button"
                accessibilityLabel={row.label}
                onPress={row.onPress ?? showMenuPreparing}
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
      <View style={styles.accountActions}>
        <LogoutButton onBusyChange={setLoggingOut} />
        <WithdrawEntryButton disabled={loggingOut} />
      </View>
    </ScrollView>
  );
}

/** 머리 자리 오류 한 줄(design S-19 오류): alert 20 ink-muted + body ink-muted + text 버튼 [다시 시도] primary 48 */
function HeaderError({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={styles.headerError}>
      <Icon name="alert-circle" size={20} color={colors.inkMuted} />
      <Text style={styles.headerErrorText}>이 부분을 불러오지 못했어요</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="다시 시도"
        onPress={onRetry}
        style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
      >
        <Text style={styles.retryLabel}>다시 시도</Text>
      </Pressable>
    </View>
  );
}

/**
 * 포커스를 다시 받을 때(첫 포커스 제외) 내 정보를 조용히 다시 읽는다(#142).
 * 실패해도 이전 값을 두는 revalidate를 쓴다(refresh는 실패하면 오류 상태가 되어 첫 화면 오류로 간다).
 */
function useRefreshOnReturn(refresh: () => void) {
  const focusedBefore = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!focusedBefore.current) {
        focusedBefore.current = true;
        return;
      }
      refresh();
    }, [refresh]),
  );
}

/** 사진 없음 기본 모양(S-19): neutral-soft 원 + user 28 ink-muted. 장식이라 읽지 않는다 */
function DefaultPhoto() {
  return (
    <View
      style={styles.defaultPhoto}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Icon name="user" size={28} color={colors.inkMuted} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceSunken },
  content: { paddingHorizontal: spacing.screenX, gap: spacing.space6 },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.space3 },
  headerMain: { flex: 1, gap: 2 },
  name: { ...typography.title1, color: colors.ink },
  caption: { ...typography.caption, color: colors.inkMuted },
  headerError: { flexDirection: "row", alignItems: "center", gap: spacing.space2 },
  headerErrorText: { ...typography.body, color: colors.inkMuted, flex: 1 },
  retry: { minHeight: sizes.buttonMd, justifyContent: "center", paddingHorizontal: spacing.space2 },
  retryLabel: { ...withWeight(typography.body, "700"), color: colors.primary },
  defaultPhoto: {
    width: 56,
    height: 56,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.neutralSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  group: { gap: spacing.space2 },
  accountActions: { gap: spacing.space3 },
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

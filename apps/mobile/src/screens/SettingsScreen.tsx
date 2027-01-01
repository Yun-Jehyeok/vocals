// C-07 설정 (#182, NOTI-01, CHAT-07, CHAT-08, DM-06, NFR-02, design C-07, 팀장 결정 #182 T1~T3).
// S-19·T-23(승인·정지) "앱" 묶음의 [설정]에서 쌓이는 화면. 학생·트레이너 같은 화면, 탭바 없음, 바탕 surface-sunken.
// 순서: 알림 → 문의 → 약관 → 앱 정보. 서버를 부르지 않는다(본인 기기 값과 앱 설정 값만 읽는다) — 로딩·오류 화면이 없다.
// - 알림: 기기 푸시 권한(expo-notifications getPermissionsAsync)이 granted면 "켜짐", 그 밖은 "꺼짐". 열 때와 앱이 다시
//   앞으로 올 때(AppState active, 기기 설정에서 돌아올 때) 읽는다. 권한 창(requestPermissionsAsync)은 띄우지 않는다.
//   [기기 알림 설정 열기] → Linking.openSettings(). 아래 InfoNote로 채팅 알림은 방 메뉴에서 끈다고 알린다(종류별 스위치 없음, P2 A).
// - 문의: EXPO_PUBLIC_SUPPORT_EMAIL이 있을 때만. 누르면 mailto:<이메일>. 메일 앱을 열 수 없으면 Alert [닫기][복사],
//   [복사] → 클립보드 + Toast.
// - 웹(#193, P5 A·T4): 웹은 푸시가 없다. 알림 카드에 "웹에서는 푸시 알림이 오지 않아요" 줄 하나(누르지 않음)만 두고
//   권한을 읽지 않으며 [기기 알림 설정 열기]·채팅 알림 InfoNote를 그리지 않는다(Linking.openSettings 웹 미지원).
// - 약관: EXPO_PUBLIC_TERMS_URL·EXPO_PUBLIC_PRIVACY_URL 중 값이 있는 줄만. 앱 안 브라우저 시트로 연다(openDocument).
// - 앱 정보: 버전(Constants.expoConfig.version)만(T3). 로그아웃·탈퇴는 S-19·T-23에 그대로 둔다(T1).
import Constants from "expo-constants";
import * as Clipboard from "expo-clipboard";
import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import {
  Alert,
  AppState,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppBar } from "../components/AppBar";
import type { IconName } from "../components/Icon";
import { Icon } from "../components/Icon";
import { InfoRow } from "../components/InfoRow";
import { InfoNote } from "../components/Notice";
import { Skeleton, SkeletonBlock } from "../components/Skeleton";
import { StatusBadge } from "../components/StatusBadge";
import { useToast } from "../components/Toast";
import { readPrivacyUrl, readSupportEmail, readTermsUrl } from "../config";
import { openDocument } from "../lib/openDocument";
import { colors, radii, sizes, spacing, typography, withWeight } from "../theme";

/** C-07 주소 */
export const SETTINGS_PATH = "/settings";

export const CHAT_MUTE_NOTE = "채팅 알림은 채팅방 메뉴에서 방마다 끌 수 있어요.";
const COPIED_TOAST = "이메일 주소를 복사했어요";
/** 웹 푸시 없음 안내(#193, C-07·C-06) */
export const WEB_NO_PUSH = "웹에서는 푸시 알림이 오지 않아요";

type Permission = "on" | "off" | null;

/** 기기 푸시 권한을 읽는다: 열 때 + 앱이 다시 앞으로 올 때. 읽기 전에는 null */
function useNotificationPermission(enabled: boolean): Permission {
  const [permission, setPermission] = useState<Permission>(null);
  useEffect(() => {
    if (!enabled) return undefined;
    let active = true;
    const read = () => {
      Notifications.getPermissionsAsync()
        .then((p) => {
          if (active)
            setPermission(p.status === Notifications.PermissionStatus.GRANTED ? "on" : "off");
        })
        .catch(() => {
          if (active) setPermission("off");
        });
    };
    read();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") read();
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, [enabled]);
  return permission;
}

export function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { showToast } = useToast();
  const web = Platform.OS === "web";
  const permission = useNotificationPermission(!web);
  // 앱 설정 값은 빌드 때 정해진다. 화면을 여는 동안 바뀌지 않으므로 한 번만 읽는다
  const [email] = useState(readSupportEmail);
  const [termsUrl] = useState(readTermsUrl);
  const [privacyUrl] = useState(readPrivacyUrl);
  const version = Constants.expoConfig?.version ?? "-";

  const back = () => {
    if (router.canGoBack()) router.back();
    else router.dismissTo("/");
  };

  const copyEmail = async (value: string) => {
    try {
      await Clipboard.setStringAsync(value);
      showToast(COPIED_TOAST, { placement: "screenBottom" });
    } catch {
      // 복사하지 못하면 아무 안내 없이 둔다(이메일은 Alert 글에 보였다)
    }
  };

  const openMail = async (value: string) => {
    try {
      await Linking.openURL(`mailto:${value}`);
    } catch {
      Alert.alert("메일 앱을 열 수 없어요", `이메일 주소를 복사해서 보내 주세요.\n${value}`, [
        { text: "닫기", style: "cancel" },
        { text: "복사", onPress: () => copyEmail(value) },
      ]);
    }
  };

  const documents = [
    termsUrl ? { label: "이용약관", icon: "file-text" as IconName, url: termsUrl } : null,
    privacyUrl ? { label: "개인정보 처리방침", icon: "shield" as IconName, url: privacyUrl } : null,
  ].filter((d): d is { label: string; icon: IconName; url: string } => d !== null);

  return (
    <View style={styles.screen}>
      <AppBar title="설정" onBack={back} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.space8 }]}
      >
        {web ? (
          <Group title="알림">
            <View style={styles.card}>
              <View style={styles.row}>
                <IconCircle name="bell-off" />
                <View style={styles.rowMain}>
                  <Text style={styles.rowLabel}>{WEB_NO_PUSH}</Text>
                  <Text style={styles.meta}>
                    새 소식은 앱 안 알림 목록과 채팅 목록에서 확인해 주세요.
                  </Text>
                </View>
              </View>
            </View>
          </Group>
        ) : (
          <Group title="알림">
            <View style={styles.card}>
              <View style={styles.row}>
                <IconCircle name={permission === "on" ? "bell" : "bell-off"} />
                <View style={styles.rowMain}>
                  <Text style={styles.rowLabel}>이 기기 알림</Text>
                  {permission ? (
                    <Text style={styles.meta}>
                      {permission === "on"
                        ? "이 기기로 알림을 받아요."
                        : "기기 설정에서 켜면 알림을 받을 수 있어요."}
                    </Text>
                  ) : null}
                </View>
                {permission ? (
                  <StatusBadge
                    label={permission === "on" ? "켜짐" : "꺼짐"}
                    tone={permission === "on" ? "success" : "neutral"}
                  />
                ) : (
                  <Skeleton label="확인하는 중">
                    <SkeletonBlock width={56} height={24} />
                  </Skeleton>
                )}
              </View>
              <LinkRow
                label="기기 알림 설정 열기"
                icon="settings"
                divider
                onPress={() => void Linking.openSettings().catch(() => undefined)}
              />
            </View>
            <View style={styles.noteGap}>
              <InfoNote text={CHAT_MUTE_NOTE} />
            </View>
          </Group>
        )}

        {email ? (
          <Group title="문의">
            <View style={styles.card}>
              <LinkRow
                label="문의하기"
                meta={email}
                accessibilityLabel={`문의하기, ${email}`}
                icon="mail"
                onPress={() => void openMail(email)}
              />
            </View>
          </Group>
        ) : null}

        {documents.length > 0 ? (
          <Group title="약관">
            <View style={styles.card}>
              {documents.map((doc, i) => (
                <LinkRow
                  key={doc.label}
                  label={doc.label}
                  icon={doc.icon}
                  divider={i > 0}
                  onPress={() => void openDocument(doc.url)}
                />
              ))}
            </View>
          </Group>
        ) : null}

        <Group title="앱 정보">
          <View style={styles.card}>
            <InfoRow label="버전" value={version} divider={false} />
          </View>
        </Group>
      </ScrollView>
    </View>
  );
}

/** 묶음: 제목 label 14/500 ink-muted(좌우 4) + 아래 8 + 내용 */
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.group}>
      <Text style={styles.groupTitle}>{title}</Text>
      {children}
    </View>
  );
}

function IconCircle({ name }: { name: IconName }) {
  return (
    <View style={styles.iconCircle}>
      <Icon name={name} size={20} color={colors.ink} />
    </View>
  );
}

/** 앱 밖으로 나가는 줄(ListItem 64): 아이콘 원 40 + 이름 body-strong(+ 메타 caption) + external-link 20 line-control */
function LinkRow({
  label,
  meta,
  accessibilityLabel,
  icon,
  divider = false,
  onPress,
}: {
  label: string;
  meta?: string;
  accessibilityLabel?: string;
  icon: IconName;
  divider?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      style={({ pressed }) => [styles.row, divider && styles.divider, pressed && styles.pressed]}
    >
      <IconCircle name={icon} />
      <View style={styles.rowMain}>
        <Text style={styles.rowLabel}>{label}</Text>
        {meta ? <Text style={styles.meta}>{meta}</Text> : null}
      </View>
      <Icon name="external-link" size={20} color={colors.lineControl} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceSunken },
  content: {
    paddingTop: spacing.space6,
    paddingHorizontal: spacing.screenX,
    gap: spacing.space6,
  },
  group: { gap: spacing.space2 },
  groupTitle: {
    ...withWeight(typography.label, "500"),
    color: colors.inkMuted,
    paddingHorizontal: spacing.space1,
  },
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
  rowMain: { flex: 1, gap: 2 },
  rowLabel: { ...typography.bodyStrong, color: colors.ink },
  meta: { ...typography.caption, color: colors.inkMuted },
  // 묶음 안 사이 8 + 4 = 카드와 InfoNote 사이 12(design C-07)
  noteGap: { marginTop: spacing.space1 },
});

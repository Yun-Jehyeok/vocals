// T-05 프로필 링크 공유(#81, TRN-02, ADM-02, 팀장 결정 2026-12-11 (1)(2)(7), design T-05).
// 앱바 “링크 공유”(뒤로 가기 T-23), 탭바 없음. 제목·설명 → LinkBox vocals://t/<link_slug> → InfoNote(붙여 넣기 안내)
// → “보내는 글” 카드 → 하단 [링크 복사](secondary) [공유하기](primary).
// [링크 복사]: 링크만 클립보드에 넣고 토스트 “링크를 복사했어요”. [공유하기]: 기기 공유 시트(Share.share({ message }))만.
// 정지(suspended): 안내만(링크·복사·공유 없음). 로딩: 스켈레톤 + 두 버튼 disabled. 오류: [다시 시도].
// #193(팀장 결정 T7): 웹 주소(EXPO_PUBLIC_WEB_URL, 웹에서 비면 location.origin)가 있으면 링크는 `<웹 주소>/t/<link_slug>`
//   (iOS·Android·웹 같음)이고 InfoNote를 https 문구로 바꾼다. 웹 [공유하기]는 브라우저 공유 시트를 열고, 열 수 없으면
//   (공유 기능 없음·거부, AbortError가 아닌 실패) 링크만 복사하고 토스트 "공유할 수 없어서 링크를 복사했어요".
import { trainerLinkUrl } from "@vocals/shared";
import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import { Platform, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { useTrainer } from "../../account/AccountProvider";
import { useAuth } from "../../auth/AuthProvider";
import { AppBar } from "../../components/AppBar";
import { Button } from "../../components/Button";
import { BottomActions } from "../../components/Form";
import { Card } from "../../components/Layout";
import { InfoNote, LinkBox } from "../../components/Notice";
import { Skeleton, SkeletonBlock } from "../../components/Skeleton";
import { StateView } from "../../components/StateView";
import { useToast } from "../../components/Toast";
import { loadMyTrainerLink, shareMessage } from "../../data/trainerLink";
import { trainerLinkWebBase } from "../../link/webBase";
import { useLoader, useSkeleton } from "../../lib/useLoader";
import { useGoToTrainerTab } from "../../navigation/TrainerShell";
import { colors, radii, spacing, typography } from "../../theme";

export function LinkShareScreen() {
  const trainer = useTrainer();
  const { client } = useAuth();
  const router = useRouter();
  const goToTab = useGoToTrainerTab();
  const { showToast } = useToast();
  const userId = trainer?.me.id ?? null;
  const loader = useLoader(
    async () => {
      if (!client || !userId) throw new Error("no client");
      return loadMyTrainerLink(client, userId);
    },
    `${Boolean(client)}:${userId}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const back = () => (router.canGoBack() ? router.back() : goToTab("me"));

  const data = loader.state.status === "ready" ? loader.state.data : null;
  const link = data ? trainerLinkUrl(data.slug, trainerLinkWebBase()) : null;
  const message = data && link ? shareMessage(data.name, link) : null;

  const onCopy = async () => {
    if (!link) return;
    try {
      await Clipboard.setStringAsync(link);
      showToast("링크를 복사했어요");
    } catch {
      // 복사하지 못하면 아무 안내도 하지 않는다(토스트는 실패에 쓰지 않는다)
    }
  };
  const onShare = async () => {
    if (!message) return;
    try {
      await Share.share({ message });
    } catch (error) {
      // 시트를 닫거나 보낸 뒤에는 아무 안내도 띄우지 않는다.
      // 웹(#193): 공유 시트를 열 수 없으면(AbortError가 아닌 실패) 링크를 복사하고 알린다
      if (Platform.OS !== "web" || !link || isAbort(error)) return;
      try {
        await Clipboard.setStringAsync(link);
        showToast(SHARE_FALLBACK_TOAST);
      } catch {
        // 복사도 못 하면 아무 안내도 하지 않는다(토스트는 실패에 쓰지 않는다)
      }
    }
  };

  let body;
  if (loader.state.status === "loading") {
    body = showSkeleton ? <LinkSkeleton /> : null;
  } else if (loader.state.status === "error") {
    body = (
      <StateView
        icon="alert-circle"
        tone="danger"
        title="링크를 불러오지 못했어요"
        description="연결을 확인하고 다시 시도해 주세요."
      >
        <Button label="다시 시도" onPress={loader.reload} />
      </StateView>
    );
  } else if (loader.state.data.approval !== "approved") {
    // 정지(suspended). 승인 전·거절 트레이너는 이 화면에 오지 않는다(T-02)
    body = (
      <StateView
        icon="lock"
        title="정지 중에는 링크로 프로필이 열리지 않아요"
        description="정지가 풀리면 이 화면에서 링크를 다시 복사하고 공유할 수 있어요."
      />
    );
  } else if (link && message) {
    body = (
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={styles.title}>
            내 프로필 링크
          </Text>
          <Text style={styles.lead}>
            학생이 이 링크로 들어오면 내 프로필이 열리고, [시작하기]로 바로 수강을 시작해요.
          </Text>
        </View>
        <LinkBox link={link} />
        <InfoNote text={link.startsWith("https://") ? HTTPS_NOTE : APP_LINK_NOTE} />
        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            보내는 글
          </Text>
          <Card>
            <Text style={styles.caption}>[공유하기]를 누르면 이 글이 담겨요</Text>
            {message.split("\n").map((line, i, lines) => (
              <Text
                key={line}
                style={[styles.messageLine, i === lines.length - 1 && styles.messageLink]}
              >
                {line}
              </Text>
            ))}
          </Card>
        </View>
      </ScrollView>
    );
  }

  const showActions = loader.state.status === "loading" || data?.approval === "approved";
  const ready = Boolean(link);
  return (
    <View style={styles.screen}>
      <AppBar title="링크 공유" onBack={back} />
      <View style={styles.fill}>{body}</View>
      {showActions ? (
        <BottomActions>
          <View style={styles.actions}>
            <View style={styles.fill}>
              <Button
                label="링크 복사"
                icon="copy"
                variant="secondary"
                disabled={!ready}
                onPress={() => void onCopy()}
              />
            </View>
            <View style={styles.fill}>
              <Button
                label="공유하기"
                icon="share"
                disabled={!ready}
                onPress={() => void onShare()}
              />
            </View>
          </View>
        </BottomActions>
      ) : null}
    </View>
  );
}

const APP_LINK_NOTE =
  "메신저에서는 링크가 바로 눌리지 않을 수 있어요. 학생에게 앱 홈의 ‘트레이너 링크’ 칸에 붙여 넣으라고 알려 주세요.";
const HTTPS_NOTE =
  "학생이 링크를 누르면 내 프로필이 웹에서 바로 열려요. 앱을 쓰는 학생은 앱 홈의 ‘트레이너 링크’ 칸에 붙여 넣어도 돼요.";
const SHARE_FALLBACK_TOAST = "공유할 수 없어서 링크를 복사했어요";

/** 사용자가 공유 시트를 닫았다(브라우저 AbortError) */
function isAbort(error: unknown): boolean {
  return (error as { name?: unknown } | null)?.name === "AbortError";
}

function LinkSkeleton() {
  return (
    <Skeleton style={styles.content}>
      <SkeletonBlock width="50%" height={30} />
      <SkeletonBlock height={48} />
      <SkeletonBlock height={52} radius={radii.radiusMd} />
      <SkeletonBlock height={72} radius={radii.radiusMd} />
      <SkeletonBlock height={120} radius={radii.radiusLg} />
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  fill: { flex: 1 },
  content: { padding: spacing.screenX, gap: spacing.space6, paddingBottom: spacing.space8 },
  heading: { gap: spacing.space2 },
  title: { ...typography.title1, color: colors.ink },
  lead: { ...typography.body, color: colors.inkMuted },
  section: { gap: spacing.space3 },
  sectionTitle: { ...typography.title2, color: colors.ink },
  caption: { ...typography.caption, color: colors.inkMuted },
  messageLine: { ...typography.body, color: colors.ink },
  messageLink: { color: colors.primary },
  actions: { flexDirection: "row", gap: spacing.space3 },
});

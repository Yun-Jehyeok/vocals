// S-16 제출 상세(#76: 재생만, HW-12, NFR-04, design S-16). 앱바 "제출 영상", 탭바 없음.
// 화면 너비 VideoPlayer(모서리 0, 열리면 video-playback 주소로 재생) → "n번째 제출" + 숙제 제목·제출 시각 → 내 질문.
// 시점 코멘트·코멘트 목록은 #83에서 이 아래에 붙는다. 내 제출이 아니면(RLS로 0행) 권한 없음.
import { formatSeoulDate, formatSeoulTime12 } from "@vocals/shared";
import { useRouter } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useStudent } from "../account/AccountProvider";
import { useAuth } from "../auth/AuthProvider";
import { AppBar } from "../components/AppBar";
import { Button } from "../components/Button";
import { Skeleton, SkeletonBlock } from "../components/Skeleton";
import { StateView } from "../components/StateView";
import { VideoPlayer } from "../components/Video";
import { loadSubmissionDetail } from "../data/student";
import { useLoader, useSkeleton } from "../lib/useLoader";
import { useGoToTab } from "../navigation/StudentShell";
import { colors, radii, spacing, typography } from "../theme";

export function SubmissionScreen({ submissionId }: { submissionId: string }) {
  const { client } = useAuth();
  const student = useStudent();
  const router = useRouter();
  const goToTab = useGoToTab();
  const studentId = student?.me.id ?? null;
  const loader = useLoader(
    async () => {
      if (!client || !studentId) throw new Error("no client");
      return loadSubmissionDetail(client, studentId, submissionId);
    },
    `${Boolean(client)}:${studentId}:${submissionId}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const back = () => (router.canGoBack() ? router.back() : goToTab("lessons"));

  return (
    <View style={styles.screen}>
      <AppBar title="제출 영상" onBack={back} />
      {loader.state.status === "loading" ? (
        showSkeleton ? (
          <Skeleton style={styles.skeleton}>
            <SkeletonBlock height={219} radius={0} />
            <View style={styles.body}>
              <SkeletonBlock width="40%" height={28} />
              <SkeletonBlock width="70%" height={18} />
            </View>
          </Skeleton>
        ) : null
      ) : loader.state.status === "error" ? (
        <StateView
          icon="alert-circle"
          tone="danger"
          title="제출 영상을 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요."
        >
          <Button label="다시 시도" onPress={loader.reload} />
        </StateView>
      ) : loader.state.data === null ? (
        <StateView
          icon="lock"
          title="이 영상을 볼 수 없어요"
          description="내가 제출한 영상만 볼 수 있어요."
        >
          <Button label="홈으로" variant="secondary" onPress={() => goToTab("home")} />
        </StateView>
      ) : (
        <ScrollView style={styles.fill}>
          <VideoPlayer videoId={loader.state.data.video_id} />
          <View style={styles.body}>
            <View style={styles.titleBlock}>
              <Text accessibilityRole="header" style={styles.title}>
                {`${loader.state.data.ordinal}번째 제출`}
              </Text>
              <Text style={styles.caption}>
                {`${loader.state.data.homework_title} · ${formatSeoulDate(loader.state.data.submitted_at)} ${formatSeoulTime12(loader.state.data.submitted_at)} 제출`}
              </Text>
            </View>
            {loader.state.data.question ? (
              <View style={styles.questionCard}>
                <Text style={styles.questionLabel}>내 질문</Text>
                <Text style={styles.question}>{loader.state.data.question}</Text>
              </View>
            ) : null}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  fill: { flex: 1 },
  skeleton: { gap: spacing.space6 },
  body: { padding: spacing.screenX, gap: spacing.space6 },
  titleBlock: { gap: spacing.space1 },
  title: { ...typography.title1, color: colors.ink },
  caption: { ...typography.caption, color: colors.inkMuted },
  questionCard: {
    backgroundColor: colors.surfaceSunken,
    borderRadius: radii.radiusLg,
    padding: spacing.space4,
    gap: spacing.space1,
  },
  questionLabel: { ...typography.label, color: colors.inkMuted },
  question: { ...typography.body, color: colors.ink },
});

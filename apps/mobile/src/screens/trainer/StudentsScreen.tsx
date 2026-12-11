// T-07 학생 목록(PAY-05, PAY-08, design T-07): 트레이너 탭바(학생). 제목 “학생” + “수강 중 n명” → 학생 카드 목록.
// 끝나지 않은 수강권이 있는 학생과 수강권 없는 파일럿 학생(#82: 메타 “수강권 발급 전” + ‘일정 대기’). 줄: 사진 40 + 닉네임 + 수강권마다 메타 한 줄 + ‘일정 대기’ 배지 + chevron → T-08.
// 순서: 일정 대기 학생 먼저, 그다음 닉네임 가나다순(data/trainerStudents.ts).
import { useRouter } from "expo-router";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTrainer } from "../../account/AccountProvider";
import { useAuth } from "../../auth/AuthProvider";
import { Button } from "../../components/Button";
import { Card } from "../../components/Layout";
import { Avatar } from "../../components/Media";
import { Skeleton, SkeletonBlock } from "../../components/Skeleton";
import { StateView } from "../../components/StateView";
import type { StudentListItem, StudentTicketLine } from "../../data/trainerStudents";
import { loadMyStudents } from "../../data/trainerStudents";
import { initials } from "../../lib/format";
import { markUserRequest } from "../../lib/loadingClock";
import { useLoader, useSkeleton } from "../../lib/useLoader";
import { useTrainerData } from "../../navigation/TrainerShell";
import { colors, radii, spacing, typography } from "../../theme";
import { Badges, Chevron, ListRow, trainerStyles as ts } from "./common";

export function StudentsScreen() {
  const trainer = useTrainer();
  const { client } = useAuth();
  const { version } = useTrainerData();
  const insets = useSafeAreaInsets();
  const trainerId = trainer?.me.id ?? null;
  const loader = useLoader(
    async () => {
      if (!client || !trainerId) throw new Error("no client");
      return loadMyStudents(client, trainerId);
    },
    `${Boolean(client)}:${trainerId}:${version}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const refreshControl = (
    <RefreshControl refreshing={loader.refreshing} onRefresh={loader.refresh} />
  );
  const contentStyle = [
    ts.content,
    { paddingTop: insets.top + spacing.space6, paddingBottom: spacing.space8 },
  ];
  const students = loader.state.status === "ready" ? loader.state.data : null;

  return (
    <ScrollView
      style={ts.screen}
      contentContainerStyle={contentStyle}
      refreshControl={loader.state.status === "loading" ? undefined : refreshControl}
    >
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.pageTitle}>
          학생
        </Text>
        {students && students.length > 0 ? (
          <Text style={ts.meta}>{`수강 중 ${students.length}명`}</Text>
        ) : null}
      </View>
      {loader.state.status === "loading" ? (
        showSkeleton ? (
          <ListSkeleton />
        ) : null
      ) : loader.state.status === "error" ? (
        <StateView
          icon="alert-circle"
          tone="danger"
          title="학생 목록을 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요. 화면을 아래로 당겨도 새로고침돼요."
        >
          <Button label="다시 시도" onPress={loader.reload} />
        </StateView>
      ) : students && students.length === 0 ? (
        <StateView
          icon="users"
          title="수강 중인 학생이 없어요"
          description="끝나지 않은 수강권이 있는 학생이 여기에 보여요."
        />
      ) : (
        <StudentList students={students ?? []} />
      )}
    </ScrollView>
  );
}

/** 수강권 메타 한 줄: 1:1은 “1:1 · 남은 2회”, 그룹은 “반 이름 · 남은 6회” */
function ticketLine(t: StudentTicketLine): string {
  const head = t.lesson_type === "group" ? (t.group_name ?? "그룹") : "1:1";
  return `${head} · 남은 ${t.remaining_sessions}회`;
}

function StudentList({ students }: { students: StudentListItem[] }) {
  const router = useRouter();
  return (
    <Card style={ts.listCard}>
      {students.map((s, i) => (
        <ListRow
          key={s.student_id}
          divider={i > 0}
          onPress={() => {
            markUserRequest();
            router.push(`/student/${s.student_id}`);
          }}
          leading={
            <Avatar imageUrl={s.profile_image_url} text={initials(s.nickname, "start")} size={40} />
          }
          trailing={
            <View style={styles.trailing}>
              <Badges badges={[s.waiting ? { label: "일정 대기", tone: "warning" } : null]} />
              <Chevron />
            </View>
          }
        >
          <Text style={ts.rowTitle}>{s.nickname}</Text>
          {s.pending_pilot ? <Text style={ts.meta}>수강권 발급 전</Text> : null}
          {s.tickets.map((t) => (
            <Text key={t.id} style={ts.meta}>
              {ticketLine(t)}
            </Text>
          ))}
        </ListRow>
      ))}
    </Card>
  );
}

function ListSkeleton() {
  return (
    <Skeleton>
      <SkeletonBlock height={72} radius={radii.radiusLg} />
      <SkeletonBlock height={72} radius={radii.radiusLg} />
      <SkeletonBlock height={72} radius={radii.radiusLg} />
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.space1 },
  pageTitle: { ...typography.title1, color: colors.ink },
  trailing: { flexDirection: "row", alignItems: "center", gap: spacing.space2 },
});

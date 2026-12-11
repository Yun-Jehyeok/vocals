// S-17(학생)·T-22(트레이너) 채팅 목록(CHAT-01, DM-01, CHAT-08, design S-17·T-22): 탭바의 "채팅" 탭.
// 제목 "채팅" → ChatListItem 목록(마지막 메시지가 새로운 순). 줄을 누르면 채팅방(S-18·S-21·T-22 방).
// 방에서 돌아오면(이 화면이 다시 보이면) 다시 읽는다: 알림 끔 표시·나간 방·새 메시지가 바로 맞는다.
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAccount } from "../../account/AccountProvider";
import { useAuth } from "../../auth/AuthProvider";
import { Button } from "../../components/Button";
import { ChatListItem } from "../../components/Chat";
import { Skeleton, SkeletonBlock } from "../../components/Skeleton";
import { StateView } from "../../components/StateView";
import { loadChatList } from "../../data/chat";
import { markUserRequest } from "../../lib/loadingClock";
import { useLoader, useSkeleton } from "../../lib/useLoader";
import { colors, radii, spacing, typography } from "../../theme";

export function ChatListScreen({
  roomPath,
  onFindTrainer,
}: {
  /** 방 주소(학생 /chat/<id>, 트레이너 /coach-chat/<id>) */
  roomPath: (roomId: string) => string;
  /** 학생 빈 화면 [트레이너 찾기]. 트레이너는 없음 */
  onFindTrainer?: () => void;
}) {
  const { account } = useAccount();
  const { client } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const me = account.status === "ready" ? account.me : null;
  const meId = me?.id ?? null;
  const loader = useLoader(
    async () => {
      if (!client || !meId) throw new Error("no client");
      return loadChatList(client, meId);
    },
    `${Boolean(client)}:${meId}`,
  );
  const showSkeleton = useSkeleton(loader.state);

  // 처음 보일 때는 useLoader가 읽는다. 방에서 돌아와 다시 보일 때만 내용을 둔 채 다시 읽는다.
  const focusedOnce = useRef(false);
  const { refresh } = loader;
  useFocusEffect(
    useCallback(() => {
      if (!focusedOnce.current) {
        focusedOnce.current = true;
        return;
      }
      void refresh();
    }, [refresh]),
  );

  const rooms = loader.state.status === "ready" ? loader.state.data : null;
  const now = new Date();
  const isTrainer = me?.role === "trainer";

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + spacing.space6 }]}
      refreshControl={
        loader.state.status === "loading" ? undefined : (
          <RefreshControl refreshing={loader.refreshing} onRefresh={loader.refresh} />
        )
      }
    >
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.pageTitle}>
          채팅
        </Text>
      </View>
      {loader.state.status === "loading" ? (
        showSkeleton ? (
          <ListSkeleton />
        ) : null
      ) : loader.state.status === "error" ? (
        <StateView
          icon="alert-circle"
          tone="danger"
          title="채팅 목록을 불러오지 못했어요"
          description="인터넷 연결을 확인하고 다시 시도해 주세요."
        >
          <Button label="다시 시도" icon="refresh-cw" onPress={loader.reload} />
        </StateView>
      ) : rooms && rooms.length === 0 ? (
        isTrainer ? (
          <StateView
            icon="message-circle"
            title="아직 채팅방이 없어요"
            description="학생에게 첫 수강권이 생기면 내 단체 채팅방이 만들어지고 그 학생이 들어와요."
          />
        ) : (
          <StateView
            icon="message-circle"
            title="아직 채팅방이 없어요"
            description="수강권이 생기면 그 트레이너의 단체 채팅방에 자동으로 들어가요. 1:1 대화는 단체 채팅방의 참여자 목록에서 열 수 있어요."
          >
            {onFindTrainer ? (
              <Button label="트레이너 찾기" variant="secondary" onPress={onFindTrainer} />
            ) : null}
          </StateView>
        )
      ) : (
        <View style={styles.list}>
          {(rooms ?? []).map((room) => (
            <ChatListItem
              key={room.id}
              room={room}
              now={now}
              onPress={() => {
                markUserRequest();
                router.push(roomPath(room.id));
              }}
            />
          ))}
        </View>
      )}
    </ScrollView>
  );
}

function ListSkeleton() {
  return (
    <Skeleton style={styles.skeleton}>
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={styles.skeletonRow}>
          <SkeletonBlock width={48} height={48} radius={radii.radiusLg} />
          <View style={styles.skeletonText}>
            <SkeletonBlock width="60%" height={16} />
            <SkeletonBlock width="85%" height={14} />
          </View>
        </View>
      ))}
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { paddingBottom: spacing.space8 },
  header: { paddingHorizontal: spacing.screenX, paddingBottom: spacing.space4 },
  pageTitle: { ...typography.title1, color: colors.ink },
  list: { borderTopWidth: 1, borderTopColor: colors.line },
  skeleton: { paddingHorizontal: spacing.screenX, gap: spacing.space4 },
  skeletonRow: { flexDirection: "row", alignItems: "center", gap: spacing.space3 },
  skeletonText: { flex: 1, gap: spacing.space2 },
});

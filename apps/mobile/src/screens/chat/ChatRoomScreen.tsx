// 채팅방: S-18(학생 단체) · S-21(1:1) · T-22 방(트레이너 단체, 가리기·내보내기). 이슈 #84, design S-18·S-21·T-22.
// CHAT-03~08, DM-01~07, ADM-04, AUTH-06, AUTH-08. 텍스트만(사진 없음, CHAT-05).
// - 처음 읽기는 최신 50개, 위 끝까지 올리면 이전 50개(CHAT-04). 목록은 inverted(최신이 아래).
// - 실시간: 이 방의 messages INSERT를 구독하고 id로 중복을 거른다. 화면을 떠나면 구독을 끊는다.
// - 보내기·1:1 열기는 서버 함수(send-message·open-direct-chat). 나가기·가리기·내보내기·차단은 Alert 확인 뒤에만 쓴다.
// - 메뉴·시트는 BottomSheet 하나(내용만 바뀐다). 확인은 Alert.alert(취소 + 동작 이름).
import { isSameSeoulDay, normalizeMessageBody } from "@vocals/shared";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { Alert, FlatList, KeyboardAvoidingView, StyleSheet, Text, View } from "react-native";
import type { Me } from "../../account/AccountProvider";
import { useAccount } from "../../account/AccountProvider";
import { useAuth } from "../../auth/AuthProvider";
import { BottomSheet } from "../../components/BottomSheet";
import { Button } from "../../components/Button";
import type { ReportReason } from "../../components/Chat";
import {
  ChatAppBar,
  ChatBubble,
  ChatComposer,
  DateChip,
  MessageQuote,
  NewMessageChip,
  OlderLoading,
  ParticipantRow,
  PersonAvatar,
  ProfileSheetBody,
  ReportForm,
  ReportResult,
  reportReasonText,
  RestrictionNotice,
  SheetActionRow,
} from "../../components/Chat";
import { Skeleton, SkeletonBlock } from "../../components/Skeleton";
import { StateView } from "../../components/StateView";
import { StatusBadge } from "../../components/StatusBadge";
import { useToast } from "../../components/Toast";
import { readSupportEmail } from "../../config";
import type {
  ChatMember,
  ChatMessage,
  ChatPerson,
  ChatRoomData,
  ReportTarget,
  SendErrorCode,
} from "../../data/chat";
import {
  blockUser,
  hideMessage,
  kickMember,
  leaveRoom,
  loadChatRoom,
  loadMessagePage,
  loadPerson,
  openDirectChat,
  partnerName,
  personName,
  reportTarget,
  sendChatMessage,
  setRoomMuted,
  subscribeRoomMessages,
} from "../../data/chat";
import { markUserRequest } from "../../lib/loadingClock";
import { useLoader, useSkeleton } from "../../lib/useLoader";
import { markChatRoomOpen } from "../../push/pushData";
import { colors, spacing, typography } from "../../theme";

export interface ChatRoomScreenProps {
  roomId: string;
  /** 다른 방(1:1) 주소 */
  roomPath: (roomId: string) => string;
  /** S-21 상대가 트레이너일 때 [프로필 보기] 주소(학생만, S-01) */
  trainerProfilePath?: (trainerId: string) => string;
}

export function ChatRoomScreen(props: ChatRoomScreenProps) {
  const { account } = useAccount();
  const { client } = useAuth();
  const router = useRouter();
  const me = account.status === "ready" ? account.me : null;
  const meId = me?.id ?? null;
  // 이 방이 보이는 동안 이 방의 채팅 푸시는 앱 안에서 보이지 않는다(#85 CHAT-08, DM-06)
  const { roomId } = props;
  useFocusEffect(useCallback(() => markChatRoomOpen(roomId), [roomId]));
  const loader = useLoader(
    async () => {
      if (!client || !meId) throw new Error("no client");
      return loadChatRoom(client, meId, props.roomId);
    },
    `${Boolean(client)}:${meId}:${props.roomId}`,
  );
  const showSkeleton = useSkeleton(loader.state);
  const back = () => router.back();

  if (loader.state.status === "loading") {
    return (
      <View style={styles.screen}>
        <ChatAppBar title="" subtitle={null} muted={false} onBack={back} onMenu={null} />
        {showSkeleton ? <RoomSkeleton /> : null}
      </View>
    );
  }
  if (loader.state.status === "error" || !loader.state.data || !me || !client) {
    const notMember = loader.state.status === "ready" && !loader.state.data;
    return (
      <View style={styles.screen}>
        <ChatAppBar title="채팅방" subtitle={null} muted={false} onBack={back} onMenu={null} />
        {notMember ? (
          <StateView
            icon="lock"
            title="채팅방을 볼 수 없어요"
            description="이 채팅방에 참여하고 있지 않아요."
          />
        ) : (
          <StateView
            icon="alert-circle"
            tone="danger"
            title="채팅방을 불러오지 못했어요"
            description="인터넷 연결을 확인하고 다시 시도해 주세요."
          >
            <Button label="다시 시도" icon="refresh-cw" onPress={loader.reload} />
          </StateView>
        )}
      </View>
    );
  }
  return <RoomContent key={props.roomId} {...props} data={loader.state.data} me={me} />;
}

type Sheet =
  | { kind: "menu" }
  | { kind: "participants" }
  | { kind: "profile"; person: ChatPerson }
  | { kind: "message"; message: ChatMessage }
  | { kind: "report"; target: ReportTarget };

const SEND_ERROR_TEXT: Record<SendErrorCode, string> = {
  network: "메시지를 보내지 못했어요. 쓴 글은 그대로 있어요. 다시 보내 주세요.",
  failed: "메시지를 보내지 못했어요. 쓴 글은 그대로 있어요. 다시 보내 주세요.",
  restricted: "이용이 제한되어 메시지를 보내지 못했어요. 쓴 글은 그대로 있어요.",
  forbidden_word: "보낼 수 없는 낱말이 들어 있어요. 글을 고쳐 다시 보내 주세요.",
  not_member: "이 채팅방에 참여하고 있지 않아 보낼 수 없어요.",
  invalid_body: "1,000자까지 보낼 수 있어요.",
};

/** 아래(최신)에서 이만큼 안이면 "맨 아래를 보는 중"(새 메시지가 오면 따라 내려간다) */
const FOLLOW_WITHIN = 120;
/** 위 끝에서 이만큼 안이면 이전 메시지를 읽는다 */
const OLDER_WITHIN = 200;

function failAlert(title: string) {
  Alert.alert(title, "다시 시도해 주세요.", [{ text: "확인" }]);
}

/** 참여자 순서: 트레이너 → 나 → 닉네임 가나다순 → 탈퇴한 사용자 */
function sortMembers(members: ChatMember[], meId: string): ChatMember[] {
  const rank = (m: ChatMember) =>
    m.person.withdrawn ? 3 : m.person.role === "trainer" ? 0 : m.person.id === meId ? 1 : 2;
  return [...members].sort(
    (a, b) => rank(a) - rank(b) || a.person.nickname.localeCompare(b.person.nickname, "ko"),
  );
}

function RoomContent({
  data,
  me,
  roomId,
  roomPath,
  trainerProfilePath,
}: ChatRoomScreenProps & { data: ChatRoomData; me: Me }) {
  const { client } = useAuth();
  const router = useRouter();
  const { showToast } = useToast();
  const supportEmail = readSupportEmail();
  const listRef = useRef<FlatList<ChatMessage>>(null);

  const [messages, setMessages] = useState<ChatMessage[]>(data.messages);
  const [senders, setSenders] = useState<Record<string, ChatPerson>>(data.senders);
  const [members, setMembers] = useState<ChatMember[]>(data.members);
  const [blocked, setBlocked] = useState<string[]>(data.blocked);
  const [muted, setMuted] = useState(data.muted);
  const [hasOlder, setHasOlder] = useState(data.hasOlder);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [newChip, setNewChip] = useState(false);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [opening, setOpening] = useState(false);
  const [report, setReport] = useState<{
    reason: ReportReason | null;
    other: string;
    sending: boolean;
    failed: boolean;
    result: "done" | "already" | null;
  }>({ reason: null, other: "", sending: false, failed: false, result: null });

  const isGroup = data.type === "group";
  const myGroupRoom = isGroup && me.role === "trainer" && data.trainer_id === me.id;

  // 실시간 콜백·스크롤 처리에서 지금 값을 읽는다
  const blockedRef = useRef(blocked);
  const sendersRef = useRef(senders);
  const atBottomRef = useRef(true);
  const olderRef = useRef({ loading: false, hasOlder, oldest: messages.at(-1) ?? null });
  useEffect(() => {
    blockedRef.current = blocked;
    sendersRef.current = senders;
    olderRef.current = {
      loading: olderRef.current.loading,
      hasOlder,
      oldest: messages.at(-1) ?? null,
    };
  });

  const addMessage = useCallback((message: ChatMessage) => {
    setMessages((prev) =>
      prev.some((m) => m.id === message.id)
        ? prev
        : [message, ...prev].sort(
            (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || (b.id < a.id ? -1 : 1),
          ),
    );
  }, []);

  useEffect(() => {
    if (!client) return;
    return subscribeRoomMessages(client, roomId, (message) => {
      if (blockedRef.current.includes(message.sender_id)) return;
      addMessage(message);
      if (message.sender_id !== me.id && !atBottomRef.current) setNewChip(true);
      if (!sendersRef.current[message.sender_id]) {
        void loadPerson(client, message.sender_id)
          .then((person) => setSenders((prev) => ({ ...prev, [person.id]: person })))
          .catch(() => undefined);
      }
    });
  }, [client, roomId, me.id, addMessage]);

  const loadOlder = useCallback(async () => {
    const state = olderRef.current;
    if (!client || state.loading || !state.hasOlder || !state.oldest) return;
    olderRef.current = { ...state, loading: true };
    setLoadingOlder(true);
    try {
      const page = await loadMessagePage(client, roomId, state.oldest);
      setMessages((prev) => {
        const known = new Set(prev.map((m) => m.id));
        return [...prev, ...page.messages.filter((m) => !known.has(m.id))];
      });
      setSenders((prev) => ({ ...page.senders, ...prev }));
      setHasOlder(page.hasOlder);
    } catch {
      // 다음에 위로 올리면 다시 읽는다
    } finally {
      olderRef.current = { ...olderRef.current, loading: false };
      setLoadingOlder(false);
    }
  }, [client, roomId]);

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    // inverted 목록: y = 0이 맨 아래(최신), 위 끝은 내용 높이 - 화면 높이
    const atBottom = contentOffset.y < FOLLOW_WITHIN;
    atBottomRef.current = atBottom;
    if (atBottom && newChip) setNewChip(false);
    const toTop = contentSize.height - layoutMeasurement.height - contentOffset.y;
    if (contentSize.height > layoutMeasurement.height && toTop < OLDER_WITHIN) void loadOlder();
  };

  const scrollToBottom = () => {
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
    setNewChip(false);
  };

  const visibleMessages = useMemo(
    () => messages.filter((m) => !blocked.includes(m.sender_id)),
    [messages, blocked],
  );

  const send = async () => {
    const body = normalizeMessageBody(draft);
    if (!client || !body || sending) return;
    markUserRequest();
    setSending(true);
    setSendError(null);
    const result = await sendChatMessage(client, roomId, body);
    setSending(false);
    if (!result.ok) {
      setSendError(SEND_ERROR_TEXT[result.error]);
      return;
    }
    setDraft("");
    if (result.message) addMessage(result.message);
    scrollToBottom();
  };

  // --- 메뉴·시트 동작 ---

  const closeSheet = () => setSheet(null);
  const openReport = (target: ReportTarget) => {
    setReport({ reason: null, other: "", sending: false, failed: false, result: null });
    setSheet({ kind: "report", target });
  };

  const toggleMuted = async () => {
    if (!client) return;
    const next = !muted;
    setSheet(null);
    if (await setRoomMuted(client, me.id, roomId, next)) {
      setMuted(next);
      showToast(next ? "알림을 껐어요" : "알림을 켰어요");
    } else failAlert("알림 설정을 바꾸지 못했어요");
  };

  const confirmLeave = () => {
    setSheet(null);
    Alert.alert(
      "단체 채팅방에서 나갈까요?",
      "나가면 이 방의 메시지를 볼 수 없어요. 이 트레이너의 수강권이 새로 생길 때까지 다시 들어오지 않아요.",
      [
        { text: "취소", style: "cancel" },
        {
          text: "나가기",
          style: "destructive",
          onPress: () => {
            void (async () => {
              if (!client) return;
              if (await leaveRoom(client, me.id, roomId)) {
                showToast("채팅방에서 나왔어요");
                router.back();
              } else failAlert("채팅방에서 나가지 못했어요");
            })();
          },
        },
      ],
    );
  };

  const confirmBlock = (person: ChatPerson) => {
    Alert.alert(
      `${personName(person)} 님을 차단할까요?`,
      "차단하면 이 사람의 메시지가 보이지 않고 새 1:1 대화도 열 수 없어요. 차단은 풀 수 없어요.",
      [
        { text: "취소", style: "cancel" },
        {
          text: "차단",
          style: "destructive",
          onPress: () => {
            void (async () => {
              if (!client) return;
              if (await blockUser(client, me.id, person.id)) {
                setBlocked((prev) => (prev.includes(person.id) ? prev : [...prev, person.id]));
                setSheet(null);
                showToast("차단했어요");
              } else failAlert("차단하지 못했어요");
            })();
          },
        },
      ],
    );
  };

  const confirmKick = (person: ChatPerson) => {
    Alert.alert(
      `${personName(person)} 님을 내보낼까요?`,
      "내보내면 이 학생은 단체 채팅방의 메시지를 볼 수 없어요. 수강권이 새로 생겨도 자동으로 다시 들어오지 않아요.",
      [
        { text: "취소", style: "cancel" },
        {
          text: "내보내기",
          style: "destructive",
          onPress: () => {
            void (async () => {
              if (!client) return;
              if (await kickMember(client, roomId, person.id)) {
                setMembers((prev) => prev.filter((m) => m.person.id !== person.id));
                setSheet(null);
                showToast("내보냈어요");
              } else failAlert("내보내지 못했어요");
            })();
          },
        },
      ],
    );
  };

  const confirmHide = (message: ChatMessage) => {
    setSheet(null);
    Alert.alert(
      "이 메시지를 가릴까요?",
      "학생에게는 이 메시지가 보이지 않아요. 가린 메시지는 되돌릴 수 없어요.",
      [
        { text: "취소", style: "cancel" },
        {
          text: "가리기",
          style: "destructive",
          onPress: () => {
            void (async () => {
              if (!client) return;
              if (await hideMessage(client, me.id, message.id)) {
                setMessages((prev) =>
                  prev.map((m) => (m.id === message.id ? { ...m, hidden_by: me.id } : m)),
                );
              } else failAlert("메시지를 가리지 못했어요");
            })();
          },
        },
      ],
    );
  };

  const openDirect = async (person: ChatPerson) => {
    if (!client || opening) return;
    markUserRequest();
    setOpening(true);
    const result = await openDirectChat(client, person.id);
    setOpening(false);
    if (result.ok) {
      setSheet(null);
      if (result.roomId !== roomId) router.push(roomPath(result.roomId));
      return;
    }
    if (result.error === "not_allowed") {
      Alert.alert("대화를 열 수 없어요", "지금은 이 사람과 1:1 대화를 열 수 없어요.", [
        { text: "확인" },
      ]);
    } else if (result.error === "restricted") {
      Alert.alert("새 대화를 열 수 없어요", "이용이 제한된 동안에는 새 1:1 대화를 열 수 없어요.", [
        { text: "확인" },
      ]);
    } else failAlert("대화를 열지 못했어요");
  };

  const submitReport = async (target: ReportTarget) => {
    const reason = reportReasonText(report.reason, report.other);
    if (!client || !reason || report.sending) return;
    markUserRequest();
    setReport((r) => ({ ...r, sending: true, failed: false }));
    const result = await reportTarget(client, me.id, target, reason);
    setReport((r) =>
      result === "failed"
        ? { ...r, sending: false, failed: true }
        : { ...r, sending: false, result },
    );
  };

  const onLongPress = (message: ChatMessage) => {
    const canReport = message.sender_id !== me.id;
    const canHide = myGroupRoom && message.hidden_by === null;
    if (!canReport && !canHide) return;
    setSheet({ kind: "message", message });
  };

  // --- 화면 ---

  const title = data.name;
  const subtitle = isGroup
    ? myGroupRoom
      ? `단체 · 내 채팅방 · 참여자 ${members.length}명`
      : `단체 · 참여자 ${members.length}명`
    : "1:1";
  const partner = data.partner;
  const showTrainerLine =
    !isGroup && partner && partner.role === "trainer" && !partner.withdrawn && trainerProfilePath;

  const renderItem = ({ item, index }: { item: ChatMessage; index: number }) => {
    const older = visibleMessages[index + 1];
    const showDate = older
      ? !isSameSeoulDay(older.created_at, new Date(item.created_at))
      : !hasOlder;
    const sender = senders[item.sender_id] ?? null;
    const mine = item.sender_id === me.id;
    return (
      <View style={styles.item}>
        {showDate ? <DateChip at={item.created_at} /> : null}
        <ChatBubble
          message={item}
          sender={sender}
          mine={mine}
          highlighted={sheet?.kind === "message" && sheet.message.id === item.id}
          onLongPress={() => onLongPress(item)}
          onPressSender={
            mine || !sender || sender.withdrawn
              ? null
              : () => setSheet({ kind: "profile", person: sender })
          }
        />
      </View>
    );
  };

  // iOS·Android 모두 padding(#116): Android edge-to-edge는 키보드가 떠도 창이 줄지 않아 직접 올려야 한다
  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding">
      <ChatAppBar
        title={title}
        subtitle={subtitle}
        muted={muted}
        onBack={() => router.back()}
        onMenu={() => setSheet({ kind: "menu" })}
      />
      {showTrainerLine && partner ? (
        <View style={styles.trainerLine}>
          <PersonAvatar person={partner} size={32} />
          <Text numberOfLines={1} style={styles.trainerName}>
            {partnerName(partner)}
          </Text>
          <StatusBadge label="트레이너" tone="primary" />
          <View style={styles.trainerButton}>
            <Button
              label="프로필 보기"
              variant="secondary"
              size="md"
              accessibilityLabel="트레이너 프로필 보기"
              onPress={() => {
                markUserRequest();
                router.push(trainerProfilePath(partner.id));
              }}
            />
          </View>
        </View>
      ) : null}
      <FlatList
        ref={listRef}
        accessibilityLabel="메시지 목록"
        style={styles.list}
        contentContainerStyle={styles.listContent}
        data={visibleMessages}
        keyExtractor={(m) => m.id}
        renderItem={renderItem}
        inverted
        onScroll={onScroll}
        scrollEventThrottle={16}
        maintainVisibleContentPosition={{
          minIndexForVisible: 0,
          autoscrollToTopThreshold: FOLLOW_WITHIN,
        }}
        ListFooterComponent={loadingOlder ? <OlderLoading /> : undefined}
        keyboardShouldPersistTaps="handled"
      />
      {newChip ? <NewMessageChip onPress={scrollToBottom} /> : null}
      {data.restricted ? (
        <RestrictionNotice supportEmail={supportEmail} />
      ) : (
        <ChatComposer
          value={draft}
          onChangeText={(text) => {
            setDraft(text);
            if (sendError) setSendError(null);
          }}
          canSend={normalizeMessageBody(draft) !== null}
          sending={sending}
          error={sendError}
          onSend={() => void send()}
        />
      )}
      <BottomSheet
        visible={sheet !== null}
        title={sheetTitle(sheet, members.length)}
        onClose={closeSheet}
      >
        {sheet?.kind === "menu" ? (
          <>
            <SheetActionRow
              icon={muted ? "bell" : "bell-off"}
              label={muted ? "알림 켜기" : "알림 끄기"}
              onPress={() => void toggleMuted()}
            />
            <SheetActionRow
              icon="users"
              label="참여자 목록"
              onPress={() => setSheet({ kind: "participants" })}
            />
            {isGroup && me.role === "student" ? (
              <SheetActionRow icon="log-out" label="나가기" danger onPress={confirmLeave} />
            ) : null}
          </>
        ) : sheet?.kind === "participants" ? (
          sortMembers(members, me.id).map((m) => (
            <ParticipantRow
              key={m.person.id}
              person={m.person}
              me={m.person.id === me.id}
              onPress={() => setSheet({ kind: "profile", person: m.person })}
            />
          ))
        ) : sheet?.kind === "profile" ? (
          <ProfileSheetBody
            person={sheet.person}
            opening={opening}
            blocked={blocked.includes(sheet.person.id)}
            canKick={
              myGroupRoom &&
              sheet.person.role === "student" &&
              members.some((m) => m.person.id === sheet.person.id)
            }
            onOpenDirect={() => void openDirect(sheet.person)}
            onReport={() => openReport({ type: "user", id: sheet.person.id })}
            onBlock={() => confirmBlock(sheet.person)}
            onKick={() => confirmKick(sheet.person)}
          />
        ) : sheet?.kind === "message" ? (
          <>
            <MessageQuote
              sender={
                sheet.message.sender_id === me.id
                  ? me.nickname
                  : personName(senders[sheet.message.sender_id])
              }
              body={sheet.message.body ?? ""}
            />
            {sheet.message.sender_id !== me.id ? (
              <SheetActionRow
                icon="flag"
                label="신고"
                onPress={() => openReport({ type: "message", id: sheet.message.id })}
              />
            ) : null}
            {myGroupRoom && sheet.message.hidden_by === null ? (
              <SheetActionRow
                icon="eye-off"
                label="가리기"
                danger
                onPress={() => confirmHide(sheet.message)}
              />
            ) : null}
          </>
        ) : sheet?.kind === "report" ? (
          report.result ? (
            <ReportResult kind={report.result} supportEmail={supportEmail} onDone={closeSheet} />
          ) : (
            <ReportForm
              reason={report.reason}
              other={report.other}
              sending={report.sending}
              failed={report.failed}
              onReason={(reason) => setReport((r) => ({ ...r, reason, failed: false }))}
              onOther={(other) => setReport((r) => ({ ...r, other }))}
              onSubmit={() => void submitReport(sheet.target)}
            />
          )
        ) : null}
      </BottomSheet>
    </KeyboardAvoidingView>
  );
}

function sheetTitle(sheet: Sheet | null, memberCount: number): string {
  switch (sheet?.kind) {
    case "menu":
      return "채팅방 메뉴";
    case "participants":
      return `참여자 ${memberCount}명`;
    case "message":
      return "메시지";
    case "report":
      return sheet.target.type === "message" ? "메시지 신고" : "사용자 신고";
    default:
      return "";
  }
}

function RoomSkeleton() {
  return (
    <Skeleton style={styles.skeleton}>
      <SkeletonBlock width="55%" height={40} />
      <SkeletonBlock width="40%" height={40} style={styles.skeletonMine} />
      <SkeletonBlock width="65%" height={56} />
      <SkeletonBlock width="35%" height={40} style={styles.skeletonMine} />
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceSunken },
  trainerLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space2,
    paddingVertical: spacing.space2,
    paddingHorizontal: spacing.screenX,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  trainerName: { ...typography.bodyStrong, color: colors.ink, flexShrink: 1 },
  trainerButton: { marginLeft: "auto" },
  list: { flex: 1 },
  listContent: { paddingHorizontal: spacing.space4, paddingVertical: spacing.space3 },
  item: { paddingVertical: spacing.space1, gap: spacing.space2 },
  skeleton: { padding: spacing.space4, gap: spacing.space3 },
  skeletonMine: { alignSelf: "flex-end" },
});

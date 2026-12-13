// 채팅 부품(docs/design.md 3장 #84): ChatListItem · ChatBubble · DateChip · ChatComposer · RestrictionNotice ·
// AppBar 채팅방 변형 · 시트 줄(SheetActionRow) · 참여자 줄 · ProfileSheet 내용 · ReportSheet 내용.
// S-17·T-22 목록과 S-18·S-21·T-22 방이 같이 쓴다. 시각 표시는 Asia/Seoul(packages/shared).
import {
  codePointLength,
  formatSeoulDate,
  formatSeoulMonthDay,
  formatSeoulTime12,
  isSameSeoulDay,
  MAX_MESSAGE_BODY_LENGTH,
  seoulParts,
} from "@vocals/shared";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ChatListRoom, ChatMessage, ChatPerson } from "../data/chat";
import { personName } from "../data/chat";
import { initials } from "../lib/format";
import { colors, radii, shadows, sizes, spacing, typography, withWeight } from "../theme";
import { RadioRow } from "./BottomSheet";
import { Button } from "./Button";
import { InlineAlert } from "./Form";
import type { IconName } from "./Icon";
import { Icon } from "./Icon";
import { inputTextStyle } from "./inputText";
import { useComposerBottomPadding } from "./Layout";
import { Avatar } from "./Media";
import { StatusBadge } from "./StatusBadge";

// ---------------------------------------------------------------------------
// 시각
// ---------------------------------------------------------------------------

/** 목록 시각: 오늘 "오후 7:12", 어제 "어제", 올해 "11월 20일", 그 전 "2025. 3. 2." */
export function chatListTime(at: string, now: Date): string {
  if (isSameSeoulDay(at, now)) return formatSeoulTime12(at);
  if (isSameSeoulDay(at, new Date(now.getTime() - 24 * 60 * 60 * 1000))) return "어제";
  const p = seoulParts(at);
  if (p.year === seoulParts(now).year) return formatSeoulMonthDay(at);
  return `${p.year}. ${p.month}. ${p.day}.`;
}

/** 사람 사진(없으면 이름 글자, 탈퇴는 neutral-soft + user) */
export function PersonAvatar({ person, size }: { person: ChatPerson | null; size: number }) {
  if (!person || person.withdrawn) {
    return (
      <View
        style={[styles.withdrawnAvatar, { width: size, height: size }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Icon name="user" size={Math.round(size / 2)} color={colors.inkMuted} />
      </View>
    );
  }
  return (
    <Avatar
      imageUrl={person.profile_image_url}
      text={initials(person.nickname || "?", "end")}
      size={size}
    />
  );
}

// ---------------------------------------------------------------------------
// ChatListItem
// ---------------------------------------------------------------------------

/** S-17·T-22 한 줄. 줄 전체가 버튼 하나(라벨 "단체, 한소리, 이번 주 숙제…, 오후 7:12, 알림 끔") */
export function ChatListItem({
  room,
  now,
  onPress,
}: {
  room: ChatListRoom;
  now: Date;
  onPress: () => void;
}) {
  const kind = room.type === "group" ? "단체" : "1:1";
  // 단체 방 미리보기에 보낸 사람 이름을 붙이지 않는다: 줄 이름에 다른 사람 닉네임이 들면
  // 그 사람과의 1:1 줄과 헷갈린다(인수 테스트 계약 "줄 이름에 방 이름", 디자인과 다른 곳으로 보고)
  const preview = room.last
    ? room.last.hidden_by
      ? "가린 메시지"
      : (room.last.body ?? "")
    : "아직 메시지가 없어요";
  const time = room.last ? chatListTime(room.last.created_at, now) : "";
  const label = [kind, room.name, preview, time, room.muted ? "알림 끔" : ""]
    .filter((part) => part !== "")
    .join(", ");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.listItem, pressed && styles.pressed]}
    >
      {room.type === "group" ? (
        <View style={styles.groupIcon}>
          <Icon name="users" color={colors.primaryPressed} />
        </View>
      ) : (
        <PersonAvatar person={room.partner} size={48} />
      )}
      <View style={styles.listMain}>
        <View style={styles.listTop}>
          <StatusBadge label={kind} tone={room.type === "group" ? "primary" : "neutral"} />
          <Text numberOfLines={1} style={styles.listName}>
            {room.name}
          </Text>
          <Text style={styles.caption}>{time}</Text>
        </View>
        <View style={styles.listBottom}>
          <Text numberOfLines={1} style={styles.listPreview}>
            {preview}
          </Text>
          {room.muted ? (
            <View style={styles.mutedMark}>
              <Icon name="bell-off" size={14} color={colors.inkMuted} />
              <Text style={styles.micro}>알림 끔</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// AppBar 채팅방 변형
// ---------------------------------------------------------------------------

export function ChatAppBar({
  title,
  subtitle,
  muted,
  onBack,
  onMenu,
}: {
  title: string;
  subtitle: string | null;
  muted: boolean;
  onBack: () => void;
  /** 없으면 메뉴 버튼이 없다(오류 화면) */
  onMenu: (() => void) | null;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingTop: insets.top }]}>
      <View style={styles.barRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="뒤로 가기"
          onPress={onBack}
          style={({ pressed }) => [styles.touch, pressed && styles.pressed]}
        >
          <Icon name="chevron-left" color={colors.ink} />
        </Pressable>
        <View style={styles.barTitles}>
          <View style={styles.barTitleLine}>
            <Text accessibilityRole="header" numberOfLines={1} style={styles.barTitle}>
              {title}
            </Text>
            {muted ? (
              <View accessible accessibilityLabel="알림 끔">
                <Icon name="bell-off" size={16} color={colors.inkMuted} />
              </View>
            ) : null}
          </View>
          {subtitle ? <Text style={styles.micro}>{subtitle}</Text> : null}
        </View>
        {onMenu ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="채팅방 메뉴"
            onPress={onMenu}
            style={({ pressed }) => [styles.touch, pressed && styles.pressed]}
          >
            <Icon name="more-vertical" color={colors.ink} />
          </Pressable>
        ) : (
          <View style={styles.touch} />
        )}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// ChatBubble · DateChip
// ---------------------------------------------------------------------------

/** 날짜 구분 칩 "12월 11일 (금)" */
export function DateChip({ at }: { at: string }) {
  return (
    <View style={styles.dateChipWrap}>
      <Text style={styles.dateChip}>{formatSeoulDate(at)}</Text>
    </View>
  );
}

/**
 * 말풍선 한 개. 남의 메시지: 사진 32(터치 48, 라벨 "닉네임 정보 보기") + 닉네임 + ['트레이너'] → 말풍선 + 시각.
 * 내 메시지: 오른쪽, primary. 탈퇴: "탈퇴한 사용자"(사진 버튼 없음). 가린 메시지(트레이너만 보인다): 점선 + "가린 메시지".
 * 길게 누르면(400ms) onLongPress. 그동안·메뉴가 열린 동안 강조.
 */
export function ChatBubble({
  message,
  sender,
  mine,
  highlighted,
  onLongPress,
  onPressSender,
}: {
  message: ChatMessage;
  sender: ChatPerson | null;
  mine: boolean;
  highlighted: boolean;
  onLongPress: () => void;
  onPressSender: (() => void) | null;
}) {
  const time = formatSeoulTime12(message.created_at);
  const hidden = message.hidden_by !== null;
  const body = message.body ?? "";
  const bubble = (
    <Pressable
      onLongPress={onLongPress}
      delayLongPress={400}
      accessibilityHint="길게 누르면 메뉴가 열려요"
      style={[
        styles.bubble,
        mine ? styles.bubbleMine : styles.bubbleOther,
        hidden && styles.bubbleHidden,
        highlighted && styles.bubbleHighlighted,
      ]}
    >
      {hidden ? (
        <View style={styles.hiddenTag}>
          <Icon name="eye-off" size={14} color={colors.inkMuted} />
          <Text style={styles.micro}>가린 메시지</Text>
        </View>
      ) : null}
      <Text
        style={[
          styles.bubbleText,
          mine && !hidden && !highlighted && styles.bubbleTextMine,
          hidden && styles.bubbleTextHidden,
        ]}
      >
        {body}
      </Text>
    </Pressable>
  );
  if (mine) {
    return (
      <View style={styles.mineRow}>
        <Text style={styles.time}>{time}</Text>
        {bubble}
      </View>
    );
  }
  const name = personName(sender);
  const trainer = sender?.role === "trainer" && !sender.withdrawn;
  return (
    <View style={styles.otherRow}>
      {onPressSender && sender && !sender.withdrawn ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${name} 정보 보기`}
          onPress={onPressSender}
          style={({ pressed }) => [styles.senderTouch, pressed && styles.pressed]}
        >
          <PersonAvatar person={sender} size={32} />
        </Pressable>
      ) : (
        <View style={styles.senderTouch}>
          <PersonAvatar person={sender} size={32} />
        </View>
      )}
      <View style={styles.otherMain}>
        <View style={styles.senderLine}>
          <Text style={sender && !sender.withdrawn ? styles.senderName : styles.senderWithdrawn}>
            {name}
          </Text>
          {trainer ? <StatusBadge label="트레이너" tone="primary" /> : null}
        </View>
        <View style={styles.otherBubbleLine}>
          {bubble}
          <Text style={styles.time}>{time}</Text>
        </View>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// ChatComposer · RestrictionNotice
// ---------------------------------------------------------------------------

const COUNTER_FROM = 900;
const withCommas = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/**
 * 하단 고정 입력(design ChatComposer): 여러 줄 입력(라벨 "메시지") + [보내기]. 사진·첨부 버튼 없음.
 * [보내기] disabled: 공백을 지운 글이 비었거나 1,000자 넘음, 보내는 중, 로딩 중. 실패는 입력 위 InlineAlert(글 유지).
 */
export function ChatComposer({
  value,
  onChangeText,
  canSend,
  sending,
  error,
  inactive = false,
  onSend,
}: {
  value: string;
  onChangeText: (text: string) => void;
  canSend: boolean;
  sending: boolean;
  error: string | null;
  inactive?: boolean;
  onSend: () => void;
}) {
  // 하단 고정 입력: 아래 padding에 안전 영역을 더하되, Android 키보드가 떠 있으면 더하지 않는다(#105·#116)
  const bottomPadding = useComposerBottomPadding(spacing.space3);
  const length = codePointLength(value.trim());
  const over = length > MAX_MESSAGE_BODY_LENGTH;
  const disabled = !canSend || sending || inactive;
  return (
    <View style={[styles.composer, bottomPadding]}>
      {error ? <InlineAlert text={error} /> : null}
      <View style={styles.inputRow}>
        <TextInput
          accessibilityLabel="메시지"
          placeholder="메시지를 써 주세요"
          placeholderTextColor={colors.inkMuted}
          multiline
          value={value}
          onChangeText={onChangeText}
          editable={!inactive}
          style={[
            styles.input,
            value.length > 0 && styles.inputFilled,
            over && styles.inputOver,
            inactive && styles.inputReadOnly,
            inputTextStyle(true),
          ]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="보내기"
          accessibilityState={{ disabled, busy: sending }}
          disabled={disabled}
          onPress={onSend}
          style={({ pressed }) => [
            styles.send,
            disabled ? styles.sendDisabled : null,
            pressed && !disabled && styles.sendPressed,
          ]}
        >
          {sending ? <ActivityIndicator size="small" color={colors.inkDisabled} /> : null}
          <Text style={[styles.sendLabel, disabled && styles.sendLabelDisabled]}>
            {sending ? "보내는 중" : "보내기"}
          </Text>
        </Pressable>
      </View>
      {length >= COUNTER_FROM ? (
        <View style={styles.counterLine}>
          <Text style={[styles.caption, styles.counterHint, over && styles.dangerText]}>
            {over ? "1,000자까지 보낼 수 있어요." : ""}
          </Text>
          <Text style={[styles.caption, over && styles.dangerText]}>
            {`${withCommas(length)} / ${withCommas(MAX_MESSAGE_BODY_LENGTH)}`}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** 문의처 메일 버튼(mail 20 + 이메일, 높이 48, mailto:) */
export function MailButton({ email }: { email: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${email}로 메일 보내기`}
      onPress={() => void Linking.openURL(`mailto:${email}`).catch(() => undefined)}
      style={({ pressed }) => [styles.mailButton, pressed && styles.pressed]}
    >
      <Icon name="mail" size={20} color={colors.ink} />
      <Text style={styles.mailText}>{email}</Text>
    </Pressable>
  );
}

/** 이용 제한 중 입력 칸 자리(ADM-04) */
export function RestrictionNotice({ supportEmail }: { supportEmail: string | null }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.composer, { paddingBottom: spacing.space3 + insets.bottom }]}>
      <View accessibilityLiveRegion="polite" style={styles.restriction}>
        <View style={styles.restrictionHead}>
          <Icon name="lock" size={20} color={colors.inkMuted} />
          <Text style={styles.restrictionTitle}>이용이 제한되어 메시지를 보낼 수 없어요</Text>
        </View>
        <Text style={styles.caption}>
          {supportEmail
            ? "메시지는 계속 읽을 수 있어요. 궁금한 점은 이메일로 문의해 주세요."
            : "메시지는 계속 읽을 수 있어요."}
        </Text>
        {supportEmail ? <MailButton email={supportEmail} /> : null}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// 시트 내용
// ---------------------------------------------------------------------------

/** 메뉴 시트 한 줄(56): 아이콘 + 글. 버튼 이름은 글 그대로 */
export function SheetActionRow({
  icon,
  label,
  danger = false,
  onPress,
}: {
  icon: IconName;
  label: string;
  danger?: boolean;
  onPress: () => void;
}) {
  const color = danger ? colors.dangerInk : colors.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.sheetRow, pressed && styles.pressed]}
    >
      <Icon name={icon} color={color} />
      <Text style={[styles.sheetRowText, { color }]}>{label}</Text>
    </Pressable>
  );
}

/**
 * 참여자 목록 한 줄(64): 사진 40 + 닉네임 + 배지('트레이너', 내 줄 '나') + chevron.
 * 내 줄은 누를 수 없다(disabled, chevron 없음). 탈퇴한 사용자 줄은 버튼이 아니다.
 */
export function ParticipantRow({
  person,
  me,
  onPress,
}: {
  person: ChatPerson;
  me: boolean;
  onPress: () => void;
}) {
  const name = personName(person);
  const content = (
    <>
      <PersonAvatar person={person} size={40} />
      <Text
        numberOfLines={1}
        style={person.withdrawn ? styles.participantMuted : styles.participant}
      >
        {name}
      </Text>
      {person.role === "trainer" && !person.withdrawn ? (
        <StatusBadge label="트레이너" tone="primary" />
      ) : null}
      {me ? <StatusBadge label="나" tone="neutral" /> : null}
      {me || person.withdrawn ? null : (
        <Icon name="chevron-right" size={20} color={colors.inkMuted} />
      )}
    </>
  );
  if (person.withdrawn) return <View style={styles.participantRow}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ disabled: me }}
      disabled={me}
      onPress={onPress}
      style={({ pressed }) => [styles.participantRow, pressed && !me && styles.pressed]}
    >
      {content}
    </Pressable>
  );
}

/** ProfileSheet 내용: 사진 80 + 닉네임 + ['트레이너'] → [1:1 대화] → [신고] [차단] [내보내기] */
export function ProfileSheetBody({
  person,
  opening,
  blocked,
  canKick,
  onOpenDirect,
  onReport,
  onBlock,
  onKick,
}: {
  person: ChatPerson;
  opening: boolean;
  blocked: boolean;
  canKick: boolean;
  onOpenDirect: () => void;
  onReport: () => void;
  onBlock: () => void;
  onKick: () => void;
}) {
  return (
    <View style={styles.profile}>
      <View style={styles.profileHead}>
        <PersonAvatar person={person} size={sizes.avatarLg} />
        <View style={styles.profileName}>
          <Text style={styles.profileTitle}>{personName(person)}</Text>
          {person.role === "trainer" ? <StatusBadge label="트레이너" tone="primary" /> : null}
        </View>
      </View>
      <Button
        label="1:1 대화"
        icon="message-circle"
        busy={opening}
        accessibilityLabel="1:1 대화"
        onPress={onOpenDirect}
      />
      <Button label="신고" icon="flag" variant="secondary" size="md" onPress={onReport} />
      {blocked ? (
        <Button label="차단함" variant="secondary" size="md" disabled onPress={() => undefined} />
      ) : (
        <Button label="차단" icon="slash" variant="secondary" size="md" onPress={onBlock} />
      )}
      {canKick ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="내보내기"
          onPress={onKick}
          style={({ pressed }) => [styles.kick, pressed && styles.pressed]}
        >
          <Icon name="user-minus" size={20} color={colors.dangerInk} />
          <Text style={styles.kickText}>내보내기</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export const REPORT_REASONS = [
  "스팸·광고",
  "욕설·괴롭힘",
  "음란·불쾌한 내용",
  "플랫폼 밖 결제 유도",
  "기타",
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
const OTHER_MAX = 500;

/** 보낼 신고 사유: 고른 사유 글 그대로, 기타는 "기타: " + 입력한 글. 보낼 수 없으면 null */
export function reportReasonText(reason: ReportReason | null, other: string): string | null {
  if (!reason) return null;
  if (reason !== "기타") return reason;
  const text = other.trim();
  if (!text || codePointLength(text) > OTHER_MAX) return null;
  return `기타: ${text}`;
}

/** ReportSheet 사유 고르기: 라디오 다섯 개 → 기타면 "신고 내용" → [신고하기] */
export function ReportForm({
  reason,
  other,
  sending,
  failed,
  onReason,
  onOther,
  onSubmit,
}: {
  reason: ReportReason | null;
  other: string;
  sending: boolean;
  failed: boolean;
  onReason: (reason: ReportReason) => void;
  onOther: (text: string) => void;
  onSubmit: () => void;
}) {
  const ready = reportReasonText(reason, other) !== null;
  return (
    <View style={styles.report}>
      {failed ? <InlineAlert text="신고하지 못했어요. 다시 시도해 주세요." /> : null}
      <Text style={styles.caption}>신고 이유를 골라 주세요. 운영자가 확인한 뒤 처리해요.</Text>
      <View accessibilityRole="radiogroup">
        {REPORT_REASONS.map((r) => (
          <RadioRow key={r} label={r} selected={reason === r} onPress={() => onReason(r)} />
        ))}
      </View>
      {reason === "기타" ? (
        <View style={styles.otherField}>
          <Text style={styles.fieldLabel}>신고 내용</Text>
          <TextInput
            accessibilityLabel="신고 내용"
            placeholder="어떤 점이 문제인지 적어 주세요"
            placeholderTextColor={colors.inkMuted}
            multiline
            maxLength={OTHER_MAX}
            value={other}
            onChangeText={onOther}
            style={[
              styles.otherInput,
              other.length > 0 && styles.inputFilled,
              inputTextStyle(true),
            ]}
          />
          <Text style={styles.caption}>기타를 고르면 내용을 꼭 써 주세요.</Text>
        </View>
      ) : null}
      <Button label="신고하기" disabled={!ready} busy={sending} onPress={onSubmit} />
    </View>
  );
}

/** 신고 결과(같은 시트 안): 완료 "신고를 받았어요" · 이미 신고함 "이미 신고했어요" + 메일 버튼 + [확인] */
export function ReportResult({
  kind,
  supportEmail,
  onDone,
}: {
  kind: "done" | "already";
  supportEmail: string | null;
  onDone: () => void;
}) {
  const title = kind === "done" ? "신고를 받았어요" : "이미 신고했어요";
  const lead =
    kind === "done" ? "운영자가 확인한 뒤 처리해요." : "먼저 받은 신고를 운영자가 확인하고 있어요.";
  return (
    <View accessibilityLiveRegion="polite" style={styles.result}>
      <View style={[styles.resultCircle, kind === "already" && styles.resultCircleNeutral]}>
        <Icon
          name={kind === "done" ? "check" : "info"}
          size={32}
          color={kind === "done" ? colors.successInk : colors.inkMuted}
        />
      </View>
      <Text accessibilityRole="header" style={styles.resultTitle}>
        {title}
      </Text>
      <Text style={styles.resultText}>
        {supportEmail ? `${lead} 더 알릴 내용이 있으면 아래 이메일로 보내 주세요.` : lead}
      </Text>
      {supportEmail ? <MailButton email={supportEmail} /> : null}
      <View style={styles.resultButton}>
        <Button label="확인" onPress={onDone} />
      </View>
    </View>
  );
}

/** 메시지 시트의 인용 상자: 보낸 사람 + 글 두 줄 */
export function MessageQuote({ sender, body }: { sender: string; body: string }) {
  return (
    <View style={styles.quote}>
      <Text style={styles.quoteSender}>{sender}</Text>
      <Text numberOfLines={2} style={styles.body}>
        {body}
      </Text>
    </View>
  );
}

/** 메시지 목록 위 "이전 메시지 불러오는 중"(스피너 18 + caption) */
export function OlderLoading() {
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="이전 메시지 불러오는 중"
      style={styles.older}
    >
      <ActivityIndicator size="small" color={colors.inkMuted} />
      <Text style={styles.caption}>이전 메시지 불러오는 중</Text>
    </View>
  );
}

/** 위를 읽는 동안 새 메시지가 오면 입력 위에 뜨는 칩 */
export function NewMessageChip({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="새 메시지"
      onPress={onPress}
      style={({ pressed }) => [styles.newChip, pressed && styles.pressed]}
    >
      <Icon name="chevron-down" size={16} color={colors.primaryPressed} />
      <Text style={styles.newChipText}>새 메시지</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.85 },
  caption: { ...typography.caption, color: colors.inkMuted },
  micro: { ...typography.micro, color: colors.inkMuted },
  body: { ...typography.body, color: colors.ink },
  dangerText: { color: colors.dangerInk },
  withdrawnAvatar: {
    borderRadius: radii.radiusFull,
    backgroundColor: colors.neutralSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  // ChatListItem
  listItem: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space3,
    paddingVertical: spacing.space3,
    paddingHorizontal: spacing.screenX,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  groupIcon: {
    width: 48,
    height: 48,
    borderRadius: radii.radiusLg,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  listMain: { flex: 1, gap: 2 },
  listTop: { flexDirection: "row", alignItems: "center", gap: spacing.space2 },
  listName: { ...typography.bodyStrong, color: colors.ink, flex: 1 },
  listBottom: { flexDirection: "row", alignItems: "center", gap: spacing.space2 },
  listPreview: { ...typography.label, color: colors.inkMuted, flex: 1 },
  mutedMark: { flexDirection: "row", alignItems: "center", gap: 2 },
  // AppBar
  bar: { backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.line },
  barRow: {
    minHeight: sizes.appBar,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.space1,
  },
  touch: {
    width: sizes.touchMin,
    height: sizes.touchMin,
    alignItems: "center",
    justifyContent: "center",
  },
  barTitles: { flex: 1, paddingHorizontal: spacing.space2 },
  barTitleLine: { flexDirection: "row", alignItems: "center", gap: 6 },
  barTitle: { ...typography.title2, color: colors.ink, flexShrink: 1 },
  // ChatBubble
  dateChipWrap: { alignItems: "center", paddingVertical: spacing.space1 },
  dateChip: {
    ...typography.micro,
    color: colors.inkMuted,
    backgroundColor: colors.neutralSoft,
    borderRadius: radii.radiusFull,
    overflow: "hidden",
    paddingVertical: spacing.space1,
    paddingHorizontal: spacing.space3,
  },
  mineRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "flex-end",
    gap: 6,
    paddingLeft: 56,
  },
  otherRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.space2,
    paddingRight: 40,
  },
  senderTouch: {
    width: sizes.touchMin,
    height: sizes.touchMin,
    marginTop: -4,
    marginHorizontal: -8,
    alignItems: "center",
    justifyContent: "flex-start",
  },
  otherMain: { flexShrink: 1, gap: spacing.space1 },
  senderLine: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 24 },
  senderName: { ...withWeight(typography.label, "700"), color: colors.ink },
  senderWithdrawn: { ...typography.label, color: colors.inkMuted },
  otherBubbleLine: { flexDirection: "row", alignItems: "flex-end", gap: 6 },
  bubble: { maxWidth: 264, paddingVertical: 10, paddingHorizontal: 14 },
  bubbleOther: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderTopLeftRadius: 4,
    borderTopRightRadius: radii.radiusLg,
    borderBottomLeftRadius: radii.radiusLg,
    borderBottomRightRadius: radii.radiusLg,
  },
  bubbleMine: {
    backgroundColor: colors.primary,
    borderTopLeftRadius: radii.radiusLg,
    borderTopRightRadius: 4,
    borderBottomLeftRadius: radii.radiusLg,
    borderBottomRightRadius: radii.radiusLg,
  },
  bubbleHidden: {
    backgroundColor: colors.surfaceSunken,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.lineControl,
    gap: spacing.space1,
  },
  bubbleHighlighted: {
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  hiddenTag: { flexDirection: "row", alignItems: "center", gap: spacing.space1 },
  bubbleText: { ...typography.body, color: colors.ink },
  bubbleTextMine: { color: colors.onPrimary },
  bubbleTextHidden: { color: colors.inkMuted },
  time: { ...typography.micro, color: colors.inkMuted, fontVariant: ["tabular-nums"] },
  // ChatComposer
  composer: {
    backgroundColor: colors.surface,
    paddingTop: spacing.space3,
    paddingHorizontal: spacing.screenX,
    gap: spacing.space2,
    ...shadows.shadowBottomBar,
  },
  inputRow: { flexDirection: "row", alignItems: "flex-end", gap: spacing.space2 },
  input: {
    ...typography.body,
    flex: 1,
    minHeight: 48,
    maxHeight: 120,
    borderWidth: 1,
    borderColor: colors.lineControl,
    borderRadius: radii.radiusMd,
    paddingVertical: spacing.space3,
    paddingHorizontal: 14,
    color: colors.ink,
    backgroundColor: colors.surface,
  },
  inputFilled: { borderWidth: 2, borderColor: colors.primary },
  inputOver: { borderWidth: 2, borderColor: colors.danger },
  inputReadOnly: { backgroundColor: colors.surfaceSunken },
  send: {
    minHeight: sizes.buttonMd,
    paddingHorizontal: 18,
    borderRadius: radii.radiusMd,
    backgroundColor: colors.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.space1,
  },
  sendDisabled: { backgroundColor: colors.surfaceSunken, borderWidth: 1, borderColor: colors.line },
  sendPressed: { backgroundColor: colors.primaryPressed },
  sendLabel: { ...typography.bodyStrong, color: colors.onPrimary },
  sendLabelDisabled: { color: colors.inkDisabled },
  counterLine: { flexDirection: "row", justifyContent: "space-between" },
  counterHint: { flex: 1 },
  // RestrictionNotice
  restriction: {
    backgroundColor: colors.surfaceSunken,
    borderRadius: radii.radiusMd,
    paddingVertical: spacing.space3,
    paddingHorizontal: spacing.space4,
    gap: spacing.space2,
  },
  restrictionHead: { flexDirection: "row", alignItems: "center", gap: spacing.space2 },
  restrictionTitle: { ...typography.bodyStrong, color: colors.ink, flex: 1 },
  mailButton: {
    minHeight: sizes.touchMin,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.space2,
    borderWidth: 1,
    borderColor: colors.lineControl,
    borderRadius: radii.radiusMd,
    paddingHorizontal: spacing.space4,
    backgroundColor: colors.surface,
  },
  mailText: { ...typography.bodyStrong, color: colors.ink },
  // 시트
  sheetRow: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: spacing.space3 },
  sheetRowText: { ...typography.body },
  participantRow: {
    minHeight: sizes.listItemMin,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space3,
  },
  participant: { ...typography.bodyStrong, color: colors.ink, flexShrink: 1 },
  participantMuted: { ...typography.body, color: colors.inkMuted, flexShrink: 1 },
  profile: { gap: spacing.space3 },
  profileHead: { alignItems: "center", gap: spacing.space2, paddingBottom: spacing.space2 },
  profileName: { flexDirection: "row", alignItems: "center", gap: spacing.space2 },
  profileTitle: { ...typography.title2, color: colors.ink },
  kick: {
    minHeight: sizes.buttonMd,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.space2,
    borderWidth: 1,
    borderColor: colors.lineControl,
    borderRadius: radii.radiusMd,
    backgroundColor: colors.surface,
  },
  kickText: { ...typography.bodyStrong, color: colors.dangerInk },
  report: { gap: spacing.space3 },
  otherField: { gap: spacing.space2 },
  fieldLabel: { ...withWeight(typography.label, "700"), color: colors.ink },
  otherInput: {
    ...typography.body,
    minHeight: 96,
    borderWidth: 1,
    borderColor: colors.lineControl,
    borderRadius: radii.radiusMd,
    paddingVertical: spacing.space3,
    paddingHorizontal: 14,
    color: colors.ink,
    textAlignVertical: "top",
  },
  result: { alignItems: "center", gap: spacing.space3, paddingVertical: spacing.space4 },
  resultCircle: {
    width: 64,
    height: 64,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.successSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  resultCircleNeutral: { backgroundColor: colors.neutralSoft },
  resultTitle: { ...typography.title2, color: colors.ink, textAlign: "center" },
  resultText: { ...typography.body, color: colors.inkMuted, textAlign: "center" },
  resultButton: { alignSelf: "stretch" },
  quote: {
    backgroundColor: colors.surfaceSunken,
    borderRadius: radii.radiusMd,
    padding: spacing.space3,
    gap: 2,
  },
  quoteSender: { ...withWeight(typography.caption, "700"), color: colors.ink },
  older: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.space2,
    paddingVertical: spacing.space2,
  },
  newChip: {
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.space1,
    backgroundColor: colors.primarySoft,
    borderRadius: radii.radiusFull,
    paddingVertical: 6,
    paddingHorizontal: spacing.space3,
    marginBottom: spacing.space2,
  },
  newChipText: { ...typography.label, color: colors.primaryPressed },
});

// 영상 자리 카드와 사진 자리(이슈 #63, #76).
// 영상: 썸네일 그림 없이(범위 밖) video-bg 카드(16:9, 모서리 10) + 가운데 재생 버튼 + 재생 시간 칩(VideoThumbnail, design 3장).
// 준비되지 않은 영상(#76)은 재생 버튼 대신 clock + "영상 준비 중"이고 누를 수 없다(재생 요청 없음).
// 사진: 사진이 없으면 이름 글자 원(기본 이미지).
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { colors, radii, shadows, sizes, spacing, typography } from "../theme";
import { duration } from "../lib/format";
import { Icon } from "./Icon";

export function VideoCard({
  label,
  seconds,
  width,
  onPress,
  preparing = false,
}: {
  /** 스크린 리더 이름. "영상"이 들어간다(예: "소개 영상 1") */
  label: string;
  seconds: number | null;
  width: number;
  onPress: () => void;
  /** 아직 ready가 아님(#76): "영상 준비 중", disabled */
  preparing?: boolean;
}) {
  const time = duration(seconds);
  if (preparing) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, 영상 준비 중`}
        accessibilityState={{ disabled: true }}
        disabled
        style={[styles.video, { width }]}
      >
        <View style={styles.preparing}>
          <View style={styles.preparingIcon}>
            <Icon name="clock" color={colors.onPrimary} />
          </View>
          <Text style={styles.preparingTitle}>영상 준비 중</Text>
          <Text style={styles.preparingText}>트레이너가 올린 영상을 준비하고 있어요.</Text>
        </View>
      </Pressable>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={time ? `${label}, ${time}` : label}
      onPress={onPress}
      style={({ pressed }) => [styles.video, { width }, pressed && styles.pressed]}
    >
      {width >= 160 ? (
        <View style={styles.play}>
          <Icon name="play" color={colors.ink} />
        </View>
      ) : null}
      {time ? (
        <View style={styles.timeChip}>
          <Text style={styles.timeText}>{time}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export function Avatar({
  imageUrl,
  text,
  size,
}: {
  imageUrl: string | null | undefined;
  text: string;
  size: number;
}) {
  const style = { width: size, height: size, borderRadius: radii.radiusFull };
  if (imageUrl) {
    return <Image source={{ uri: imageUrl }} style={style} accessibilityIgnoresInvertColors />;
  }
  return (
    <View
      style={[style, styles.avatar]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Text style={[styles.avatarText, size < 48 && styles.avatarTextSmall]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  video: {
    aspectRatio: 16 / 9,
    borderRadius: radii.radiusMd,
    backgroundColor: colors.videoBg,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  pressed: { opacity: 0.85 },
  play: {
    width: sizes.playButton,
    height: sizes.playButton,
    borderRadius: radii.radiusFull,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    ...shadows.shadowPlay,
  },
  timeChip: {
    position: "absolute",
    right: spacing.space2,
    bottom: spacing.space2,
    backgroundColor: colors.scrim,
    borderRadius: radii.radiusSm,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  timeText: { ...typography.micro, color: colors.onPrimary },
  preparing: { alignItems: "center", gap: spacing.space1, paddingHorizontal: spacing.space4 },
  preparingIcon: {
    width: 48,
    height: 48,
    borderRadius: radii.radiusFull,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  preparingTitle: { ...typography.bodyStrong, color: colors.onPrimary },
  preparingText: {
    ...typography.caption,
    color: colors.onPrimary,
    opacity: 0.86,
    textAlign: "center",
  },
  avatar: {
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { ...typography.bodyStrong, color: colors.primaryPressed },
  avatarTextSmall: { ...typography.micro },
});

// ConfirmDialog(docs/design.md 3장 #193, 웹만): 웹에서 Alert.alert를 대신하는 앱 안 확인 대화상자(팀장 결정 T3).
// react-native-web의 Alert.alert는 아무것도 하지 않아 확인 버튼이 눌리지 않은 것처럼 멈춘다. 브라우저 기본 창(window.confirm)은
// 쓰지 않는다. 웹에서만 이 모듈을 읽을 때 Alert.alert를 이 대화상자로 바꿔 끼운다(Alert.alert를 부르던 곳은 그대로 둔다).
// 네이티브(iOS·Android)는 바꾸지 않는다(기기 알림창 그대로).
// 모양: 뒤 sheet-scrim(창 전체), 가운데 판 surface·모서리 16·폭 min(320, 창 폭 − 64)·여백 24/20/12. 제목 18/26/700 →
//   본문 body ink-muted → 버튼 줄(오른쪽 정렬, 사이 4. 3개 이상이면 세로로). 글자 버튼 48 이상·좌우 12:
//   cancel 500 ink, 기본 700 primary, destructive 700 danger. 버튼이 없던 곳은 [확인] 하나.
// 동작: 어느 버튼이든 누르면 닫고 그 버튼의 onPress를 부른다. Esc는 cancel 버튼과 같다(없으면 아무것도 안 함).
//   바탕을 눌러도 닫히지 않는다. 열리면 포커스는 cancel 버튼(없으면 마지막 버튼). 한 번에 하나(새로 부르면 앞 것을 바꾼다).
//   닫히면 포커스를 대화상자를 연 요소로 돌려준다(그 요소가 사라졌으면 그대로 둔다, design 5장 #193).
import type { ComponentRef } from "react";
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { AlertButton } from "react-native";
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { colors, radii, sizes, spacing, typography, withWeight } from "../theme";

interface DialogState {
  id: number;
  title: string;
  message: string | null;
  buttons: AlertButton[];
  /** 열 때 포커스가 있던 요소(웹). 닫은 뒤 돌려준다 */
  opener: unknown;
}

type Focusable = { focus?: () => void; isConnected?: boolean } | null | undefined;

function activeElement(): unknown {
  return (globalThis as { document?: { activeElement?: unknown } }).document?.activeElement ?? null;
}

function restoreFocus(target: unknown) {
  const el = target as Focusable;
  if (el && el.isConnected !== false) el.focus?.();
}

let current: DialogState | null = null;
let seq = 0;
const listeners = new Set<() => void>();

function setCurrent(next: DialogState | null) {
  current = next;
  for (const listener of listeners) listener();
}

/** 대화상자를 연다(웹). 열린 것이 있으면 새 것으로 바꾼다 */
export function showConfirmDialog(
  title: string | null | undefined,
  message?: string | null,
  buttons?: AlertButton[] | null,
): void {
  const list =
    buttons && buttons.length > 0
      ? buttons.map((b) => ({ ...b, text: b.text ?? "확인" }))
      : [{ text: "확인" }];
  const opener = current ? current.opener : activeElement();
  setCurrent({
    id: ++seq,
    title: title ?? "",
    message: message ? message : null,
    buttons: list,
    opener,
  });
}

// 웹에서만 Alert.alert를 바꿔 끼운다(T3)
if (Platform.OS === "web") {
  Alert.alert = (title, message, buttons) => showConfirmDialog(title, message, buttons);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 앱 맨 위에 한 곳만 둔다(app/_layout.tsx). 네이티브에서는 아무것도 그리지 않는다 */
export function ConfirmDialogHost() {
  const dialog = useSyncExternalStore(
    subscribe,
    () => current,
    () => current,
  );
  if (Platform.OS !== "web" || !dialog) return null;
  return <DialogView key={dialog.id} dialog={dialog} />;
}

function DialogView({ dialog }: { dialog: DialogState }) {
  const { width } = useWindowDimensions();
  const focusTarget = useRef<ComponentRef<typeof Pressable> | null>(null);
  const cancelIndex = dialog.buttons.findIndex((b) => b.style === "cancel");
  const focusIndex = cancelIndex >= 0 ? cancelIndex : dialog.buttons.length - 1;
  const stacked = dialog.buttons.length >= 3;

  useEffect(() => {
    (focusTarget.current as unknown as { focus?: () => void } | null)?.focus?.();
  }, []);

  const choose = (button: AlertButton) => {
    if (current?.id === dialog.id) {
      setCurrent(null);
      restoreFocus(dialog.opener);
    }
    button.onPress?.();
  };
  const escape = () => {
    const cancel = cancelIndex >= 0 ? dialog.buttons[cancelIndex] : undefined;
    if (cancel) choose(cancel);
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={escape}>
      <View style={styles.scrim}>
        <View
          role="alertdialog"
          aria-modal
          aria-label={dialog.title}
          style={[styles.panel, { width: Math.min(320, Math.max(width - 64, 0)) }]}
        >
          <Text style={styles.title}>{dialog.title}</Text>
          {dialog.message ? <Text style={styles.message}>{dialog.message}</Text> : null}
          <View style={[styles.buttons, stacked && styles.buttonsStacked]}>
            {dialog.buttons.map((button, index) => (
              <Pressable
                key={`${index}-${button.text ?? ""}`}
                ref={index === focusIndex ? focusTarget : undefined}
                accessibilityRole="button"
                onPress={() => choose(button)}
                style={({ pressed }) => [styles.button, pressed && styles.pressed]}
              >
                <Text
                  style={[
                    styles.buttonText,
                    button.style === "cancel"
                      ? styles.cancelText
                      : button.style === "destructive"
                        ? styles.destructiveText
                        : styles.defaultText,
                  ]}
                >
                  {button.text ?? "확인"}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.sheetScrim,
  },
  panel: {
    backgroundColor: colors.surface,
    borderRadius: radii.radiusLg,
    paddingTop: spacing.space6,
    paddingHorizontal: spacing.screenX,
    paddingBottom: spacing.space3,
    gap: spacing.space2,
    boxShadow: "0 8px 32px rgba(24,22,29,0.24)",
  },
  title: { ...typography.title2, color: colors.ink },
  message: { ...typography.body, color: colors.inkMuted },
  buttons: {
    flexDirection: "row",
    justifyContent: "flex-end",
    flexWrap: "wrap",
    gap: spacing.space1,
  },
  buttonsStacked: { flexDirection: "column", alignItems: "flex-end" },
  button: {
    minHeight: sizes.touchMin,
    paddingHorizontal: spacing.space3,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.radiusMd,
  },
  pressed: { opacity: 0.85 },
  buttonText: { ...typography.body },
  cancelText: { ...withWeight(typography.body, "500"), color: colors.ink },
  defaultText: { ...withWeight(typography.body, "700"), color: colors.primary },
  destructiveText: { ...withWeight(typography.body, "700"), color: colors.danger },
});

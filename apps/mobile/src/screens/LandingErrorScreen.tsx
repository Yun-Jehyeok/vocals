// 로그인 뒤 내 정보(users 행·수강 관계)를 읽지 못했을 때(C3). "가입 이어서 하기"로 보내지 않는다.
// 문구는 S-04·S-05 오류 아트보드와 같다. 오류 코드·기술 용어는 보여 주지 않는다(design 5장).
import { ScrollView, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAccount } from "../account/AccountProvider";
import { Button } from "../components/Button";
import { StateView } from "../components/StateView";
import { colors } from "../theme";

export function LandingErrorScreen() {
  const { reload } = useAccount();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ paddingTop: insets.top }}>
      <StateView
        icon="alert-circle"
        tone="danger"
        title="홈을 불러오지 못했어요"
        description="인터넷 연결을 확인하고 다시 시도해 주세요."
      >
        <Button label="다시 시도" onPress={reload} />
      </StateView>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
});

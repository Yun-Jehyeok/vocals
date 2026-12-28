import { Redirect } from "expo-router";
import { useEffect, useState } from "react";
import { Platform, View } from "react-native";
import { useAuth } from "../../src/auth/AuthProvider";
import { currentWebUrl, exchangeWebCallback } from "../../src/auth/webAuth";
import { colors } from "../../src/theme";

// 로그인 뒤 돌아오는 주소.
// - 네이티브(vocals://auth/callback, Expo Go는 exp://…/--/auth/callback): 코드 교환은 웹 인증 세션의 결과로
//   src/auth/kakao.ts가 한다. 딥링크로 이 경로가 열리면 첫 화면으로 돌려보낸다.
// - 웹(#192, AUTH-01, tech-stack 3.13): https://<웹 주소>/auth/callback?code=… 로 돌아온 새 페이지.
//   주소의 코드를 세션으로 한 번 바꾸고 첫 화면 분기(가입 전 C-04, 학생 S-05/S-04, 트레이너 T-06)로 간다.
//   취소·오류(?error…)·교환 실패는 교환 결과와 관계없이 C-02(로그인 안 됨)로 간다. 오류 내용은 보이지 않는다.
export default function AuthCallback() {
  if (Platform.OS !== "web") return <Redirect href="/" />;
  return <WebAuthCallback />;
}

function WebAuthCallback() {
  const { client } = useAuth();
  const [url] = useState(currentWebUrl);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!client || !url) return;
    let alive = true;
    void exchangeWebCallback(client, url).then(() => {
      if (alive) setDone(true);
    });
    return () => {
      alive = false;
    };
  }, [client, url]);

  // 설정 값이 없거나 브라우저 주소를 읽지 못하면 교환 없이 첫 화면으로
  if (!client || !url || done) return <Redirect href="/" />;
  // 교환하는 동안은 첫 화면의 스플래시와 같은 빈 화면
  return <View style={{ flex: 1, backgroundColor: colors.surface }} />;
}

// 나타날 때 150ms 페이드(동작 줄이기면 바로). 내 정보의 안내(#134 로그아웃 실패, #142 프로필 수정 저장 실패·사진 실패)가 같이 쓴다.
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { Animated } from "react-native";
import { useReduceMotion } from "../../components/Feedback";

export function FadeIn({ children }: { children: ReactNode }) {
  const reduceMotion = useReduceMotion();
  const [opacity] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduceMotion) {
      opacity.setValue(1);
      return;
    }
    const animation = Animated.timing(opacity, {
      toValue: 1,
      duration: 150,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [opacity, reduceMotion]);
  return <Animated.View style={{ opacity }}>{children}</Animated.View>;
}

import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { useReducedMotion as useInitialReducedMotion } from "react-native-reanimated";

export function useReduceMotion() {
  const [reduced, setReduced] = useState(useInitialReducedMotion());
  useEffect(() => {
    let awaitingInitialValue = true;
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
      awaitingInitialValue = false;
      setReduced(enabled);
    });
    AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (awaitingInitialValue) setReduced(enabled);
    }).catch(() => {});
    return () => {
      awaitingInitialValue = false;
      subscription.remove();
    };
  }, []);
  return reduced;
}

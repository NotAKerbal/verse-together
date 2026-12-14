import { useImperativeHandle, type ReactNode, type Ref } from "react";
import { Text, View } from "react-native";
import { GestureDetector, GestureStateManager, usePanGesture } from "react-native-gesture-handler";
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useTheme } from "../../theme/theme";
import { fonts, radii } from "../../theme/tokens";
import { useReduceMotion } from "../../theme/useReduceMotion";
import { chapterSwipeDirection, isHorizontalSwipe, type ChapterDirection, type ChapterNeighbours } from "./chapterNavigation";

function SwipeCue({ direction, label, drag, reduced }: { direction: ChapterDirection; label?: string; drag: SharedValue<number>; reduced: boolean }) {
  const { colors } = useTheme();
  const previous = direction === "previous";
  const style = useAnimatedStyle(() => {
    const progress = Math.min(1, Math.max(0, drag.get() * (previous ? 1 : -1)) / 52);
    return {
      opacity: progress,
      transform: [{ translateX: reduced ? 0 : (previous ? -24 : 24) * (1 - progress) }],
    };
  });
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        {
          position: "absolute", top: "36%", [previous ? "left" : "right"]: 12, maxWidth: "85%",
          paddingVertical: 9, paddingHorizontal: 14, borderRadius: radii.pill,
          backgroundColor: label ? colors.surfaceButtonActive : colors.surfaceCardStrong,
          borderWidth: 1, borderColor: label ? colors.surfaceButtonActive : colors.surfaceBorder,
        },
        style,
      ]}
    >
      <Text style={{ fontFamily: fonts.sansSemiBold, fontSize: 14, color: label ? colors.surfaceButtonActiveText : colors.foregroundMuted }}>
        {label ? (previous ? `← ${label}` : `${label} →`) : `No ${direction} chapter`}
      </Text>
    </Animated.View>
  );
}

type Props = {
  ref?: Ref<{ reset: () => void }>;
  children: ReactNode;
  enabled: boolean;
  neighbours: ChapterNeighbours;
  onNavigate: (direction: ChapterDirection) => void;
};

function returnToRest(drag: SharedValue<number>, reduced: boolean) {
  "worklet";
  drag.set(reduced ? 0 : withSpring(0, { stiffness: 320, damping: 32, overshootClamping: true, reduceMotion: ReduceMotion.Never }));
}

export default function ChapterSwipe({ ref, children, enabled, neighbours, onNavigate }: Props) {
  const drag = useSharedValue(0);
  const start = useSharedValue<{ x: number; y: number; activated: boolean } | null>(null);
  const committed = useSharedValue(false);
  const reduced = useReduceMotion();
  const hasPrevious = !!neighbours.previous;
  const hasNext = !!neighbours.next;
  useImperativeHandle(ref, () => ({
    reset() {
      committed.set(false);
      returnToRest(drag, reduced);
    },
  }), [committed, drag, reduced]);
  const pan = usePanGesture({
    enabled,
    maxPointers: 1,
    manualActivation: true,
    onTouchesDown: (event) => {
      "worklet";
      const touch = event.allTouches[0];
      if (!enabled || committed.get() || event.numberOfTouches !== 1 || !touch) {
        start.set(null);
        GestureStateManager.fail(event.handlerTag);
        return;
      }
      start.set({ x: touch.absoluteX, y: touch.absoluteY, activated: false });
    },
    onTouchesMove: (event) => {
      "worklet";
      const origin = start.get();
      const touch = event.allTouches[0];
      if (!origin || origin.activated || !touch) return;
      const x = touch.absoluteX - origin.x;
      const y = touch.absoluteY - origin.y;
      if (Math.max(Math.abs(x), Math.abs(y)) < 16) return;
      if (!isHorizontalSwipe(x, y)) {
        start.set(null);
        GestureStateManager.fail(event.handlerTag);
        return;
      }
      start.set({ ...origin, activated: true });
      GestureStateManager.activate(event.handlerTag);
    },
    onUpdate: (event) => {
      "worklet";
      const origin = start.get();
      if (origin) drag.set(event.absoluteX - origin.x);
    },
    onDeactivate: (event) => {
      "worklet";
      if (committed.get()) return;
      const origin = start.get();
      start.set(null);
      const direction = !enabled || event.canceled || !origin?.activated
        ? null
        : chapterSwipeDirection(event.absoluteX - origin.x, event.absoluteY - origin.y, event.velocityX, hasPrevious, hasNext);
      if (direction) {
        committed.set(true);
        scheduleOnRN(onNavigate, direction);
      } else {
        returnToRest(drag, reduced);
      }
    },
  });
  const content = useAnimatedStyle(() => {
    const x = drag.get();
    const available = x > 0 ? hasPrevious : hasNext;
    const limit = available ? 128 : 24;
    const travel = limit * Math.tanh(x * (available ? 0.8 : 0.25) / limit);
    return { transform: [{ translateX: reduced || !enabled ? 0 : travel }] };
  });
  return (
    <GestureDetector gesture={pan}>
      <View style={{ flex: 1, overflow: "hidden" }}>
        <Animated.View style={[{ flex: 1 }, content]}>{children}</Animated.View>
        {enabled ? (
          <>
            <SwipeCue direction="previous" label={neighbours.previous?.label} drag={drag} reduced={reduced} />
            <SwipeCue direction="next" label={neighbours.next?.label} drag={drag} reduced={reduced} />
          </>
        ) : null}
      </View>
    </GestureDetector>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, type ReactNode } from "react";
import { faArrowRight } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { namedVersePassages } from "../../../shared/cfmScriptures.mjs";
import { scriptureAnchor } from "@/lib/cfm/cfmAnchors";
import type { ChapterRange } from "@/lib/comeFollowMe";
import type { DailyStudyPlan } from "./dailyStudy";
import { lessonHref } from "./lessons";
import { usePassagePreview } from "./PassagePreview";
import { chapterHref, passageTarget, type PassageTarget } from "./passagePreview";
import styles from "./weeklyStudy.module.css";

function restoreScroll(top: number) {
  window.scrollTo({ top, behavior: "instant" });
}

function Activity({ text, open }: { text: string; open: ReturnType<typeof usePassagePreview>["open"] }) {
  const parts: ReactNode[] = [];
  let offset = 0;
  for (const ref of namedVersePassages(text)) {
    const target = passageTarget(ref.volume, ref.book, ref.chapter, ref.first, ref.last);
    if (!target) continue;
    const index = text.indexOf(ref.reference, offset);
    parts.push(text.slice(offset, index));
    parts.push(
      <a key={index} href={chapterHref(target, true)} onClick={(event) => {
        if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        open(target, event.currentTarget);
      }}>{ref.reference}</a>
    );
    offset = index + ref.reference.length;
  }
  return <p>{parts}{text.slice(offset)}</p>;
}

export default function StudyTogether({ plan, guideReadings }: { plan: DailyStudyPlan; guideReadings: ChapterRange[] }) {
  const router = useRouter();
  const { start } = plan;
  const besideGuide = useCallback((target: PassageTarget) => guideReadings.some((ref) =>
    ref.book === target.book && target.chapter >= ref.from && target.chapter <= ref.to
  ), [guideReadings]);
  const showBesideGuide = useCallback((target: PassageTarget) => {
    const anchor = scriptureAnchor(target.book, target.chapter, target.first, target.last);
    router.push(`${lessonHref(start)}#${anchor}`);
  }, [router, start]);
  const preview = usePassagePreview({ local: [], besideGuide, showBesideGuide, restoreScroll, showBesideLabel: "Read in the guide" });

  return (
    <div className={styles.together}>
      <div><h2>With children</h2><Activity text={plan.family} open={preview.open} /></div>
      <div><h2>Class discussion</h2><Activity text={plan.discussion} open={preview.open} /></div>
      {plan.planAnchor ? (
        <Link className={styles.textLink} href={`${lessonHref(start)}#${plan.planAnchor}`} prefetch={false}>
          Weekly study and discussion plan <FontAwesomeIcon icon={faArrowRight} aria-hidden="true" />
        </Link>
      ) : null}
      {preview.layer}
    </div>
  );
}

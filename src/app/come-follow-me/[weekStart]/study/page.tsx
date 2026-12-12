import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { readStudyPlan, studyWeeks } from "@/features/comeFollowMe/dailyStudy.server";
import { PUBLISHED_GUIDES } from "@/features/comeFollowMe/guideIndex";
import { getLessonForWeek } from "@/features/comeFollowMe/lessons";
import WeeklyStudy from "@/features/comeFollowMe/WeeklyStudy";
import styles from "@/features/comeFollowMe/lessons.module.css";

export const dynamicParams = false;

export function generateStaticParams() {
  return studyWeeks.map((weekStart) => ({ weekStart }));
}

type Props = { params: Promise<{ weekStart: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lesson = getLessonForWeek((await params).weekStart, PUBLISHED_GUIDES);
  return { title: `${lesson?.title ?? "Come, Follow Me"} · Daily study · Verse Together`, robots: { index: false } };
}

export default async function DailyStudyPage({ params }: Props) {
  const { weekStart } = await params;
  const lesson = getLessonForWeek(weekStart, PUBLISHED_GUIDES);
  if (!lesson?.week || !studyWeeks.includes(weekStart)) notFound();
  const plan = await readStudyPlan(weekStart);
  return (
    <section className={`page-shell ${styles.overview}`}>
      <WeeklyStudy lesson={lesson} plan={plan} studyWeeks={studyWeeks} />
    </section>
  );
}

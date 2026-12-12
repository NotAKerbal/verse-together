import "server-only";

import studies from "../../../content/cfm/daily-study.json";
import { readGuide, readGuides } from "@/lib/cfm/cfmGuide";
import { getLocalLdsChapter } from "@/lib/ldsLocalData.server";
import { scriptureCatalog } from "@/lib/scriptureCatalog";
import { dayKey, studyReference, type DailyStudyPlan, type StudyPassage } from "./dailyStudy";

export const studyWeeks = Object.keys(studies).sort();

async function passage(text: string): Promise<StudyPassage> {
  const ref = studyReference(text, scriptureCatalog);
  const chapter = await getLocalLdsChapter(ref.volume, ref.book, ref.chapter);
  const verses = chapter?.verses.filter((v) => v.verse >= ref.first && v.verse <= ref.last);
  if (!verses || verses.length !== ref.last - ref.first + 1) throw new Error(`Missing daily study passage: ${text}`);
  return { ...ref, verses };
}

export async function readStudyPlan(start: string): Promise<DailyStudyPlan> {
  const week = studies[start as keyof typeof studies];
  const guide = readGuides().find((entry) => entry.startDate === start);
  const planAnchor = guide && readGuide(guide).toc.find((item) => item.part === "closing" && /study plan|study and discussion plan/i.test(item.text))?.id;
  const days = await Promise.all(week.days.map(async (day, index) => {
    const [read, compare] = await Promise.all([passage(day.read), passage(day.compare)]);
    return { ...day, date: dayKey(start, index), read, compare };
  }));
  const theme = !guide && "theme" in week ? week.theme : undefined;
  return { start, days, family: week.family, discussion: week.discussion, planAnchor, theme };
}

export async function currentStudyPlans(today: string) {
  return Promise.all(studyWeeks
    .filter((start) => dayKey(start, -7) <= today && today <= dayKey(start, 7))
    .map(readStudyPlan));
}

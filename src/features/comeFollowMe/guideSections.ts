import type { GuideProse } from "../../lib/cfm/cfmGuide.ts";

export const guideLabels = {
  overview: "Overview",
  insights: "Insights",
  chapters: "Chapters",
  lessons: "Lesson ideas",
  sources: "Sources",
};

export type GuideSection = keyof typeof guideLabels;

export function proseSection({ title, kind, part }: GuideProse): GuideSection {
  if (kind === "sources") return "sources";
  if (/^(significant (insights|points)|synthesis)\b/i.test(title)) return "insights";
  return part === "closing" ? "lessons" : "overview";
}

export function guideLinks(prose: GuideProse[], chapterId: string) {
  const targets = new Map<GuideSection, string>([["overview", "guide-overview"], ["chapters", chapterId]]);
  for (const item of prose) {
    const section = proseSection(item);
    if (!targets.has(section)) targets.set(section, item.id);
  }
  return (Object.keys(guideLabels) as GuideSection[]).flatMap((section) => {
    const id = targets.get(section);
    return id ? [{ section, id, label: guideLabels[section] }] : [];
  });
}

export function weeklyMarkAnchor(part: "introduction" | "reader", startBlock: string) {
  return startBlock || (part === "introduction" ? "guide-preamble" : "guide-overview");
}

import { faArrowRight, faBookOpen, faChalkboardUser, faCompass, faLightbulb, faQuoteLeft } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { scriptureAnchor, type RangeChapter } from "@/lib/cfm/cfmAnchors";
import type { GuideProse, TocItem } from "@/lib/cfm/cfmGuide";
import { guideLinks, type GuideSection } from "./guideSections";
import styles from "./studyCompanion.module.css";

type Navigate = (id: string) => void;

const sectionIcons = {
  overview: faCompass,
  insights: faLightbulb,
  chapters: faBookOpen,
  lessons: faChalkboardUser,
  sources: faQuoteLeft,
};

function GuideLink({ id, navigate, children, current, label }: {
  id: string;
  navigate: Navigate;
  children: ReactNode;
  current?: boolean;
  label?: string;
}) {
  const follow = (event: MouseEvent) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    navigate(id);
  };
  return <a href={`#${id}`} onClick={follow} aria-label={label} aria-current={current ? "location" : undefined}>{children}</a>;
}

export function GuideSections({ prose, active, chapter, navigate }: {
  prose: GuideProse[];
  active: GuideSection;
  chapter: RangeChapter;
  navigate: Navigate;
}) {
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDismissed(true);
    };
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, []);
  const links = guideLinks(prose, scriptureAnchor(chapter.slug, chapter.chapter));
  return (
    <nav
      aria-label="Guide sections"
      className={styles.sectionNav}
      data-dismissed={dismissed || undefined}
      onClick={() => setDismissed(true)}
      onFocus={() => setDismissed(false)}
      onPointerOver={(event) => {
        if (event.target instanceof HTMLAnchorElement) setDismissed(false);
      }}
    >
      {links.map(({ section, id, label }) => (
        <GuideLink key={section} id={id} navigate={navigate} label={label} current={active === section}>
          <FontAwesomeIcon icon={sectionIcons[section]} aria-hidden="true" />
        </GuideLink>
      ))}
    </nav>
  );
}

export function ChapterList({ chapters, toc, navigate }: { chapters: RangeChapter[]; toc: TocItem[]; navigate: Navigate }) {
  return (
    <nav aria-label="Chapters" className={styles.chapterList}>
      <h2>Choose a chapter</h2>
      {chapters.map(({ slug, book, chapter }) => {
        const title = toc.find((item) => item.book === book && item.number === String(chapter))?.subtitle;
        return (
          <GuideLink key={`${slug}-${chapter}`} id={scriptureAnchor(slug, chapter)} navigate={navigate}>
            <span>{book} {chapter}</span>
            <span>{title}</span>
            <FontAwesomeIcon icon={faArrowRight} aria-hidden="true" />
          </GuideLink>
        );
      })}
    </nav>
  );
}

export function ChapterSteps({ chapters, chapter, navigate }: { chapters: RangeChapter[]; chapter: RangeChapter; navigate: Navigate }) {
  const index = chapters.indexOf(chapter);
  const previous = chapters[index - 1];
  const next = chapters[index + 1];
  return (
    <nav className={styles.chapterSteps} aria-label="Other chapters">
      {previous ? <GuideLink id={scriptureAnchor(previous.slug, previous.chapter)} navigate={navigate}>← {previous.book} {previous.chapter}</GuideLink> : <span />}
      <GuideLink id="guide-overview" navigate={navigate}>Overview</GuideLink>
      {next ? <GuideLink id={scriptureAnchor(next.slug, next.chapter)} navigate={navigate}>{next.book} {next.chapter} →</GuideLink> : <span />}
    </nav>
  );
}

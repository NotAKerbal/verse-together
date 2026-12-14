import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import LessonCoverImage, { CoverCredit } from "@/features/comeFollowMe/LessonCoverImage";
import { guideDiagramInserts } from "@/features/comeFollowMe/GuideDiagrams";
import { getLessonCover, type LessonCover } from "@/features/comeFollowMe/lessonCovers";
import LessonNoteButton from "@/features/comeFollowMe/LessonNoteButton";
import { studyHref } from "@/features/comeFollowMe/studyLinks";
import { studyWeeks } from "@/features/comeFollowMe/dailyStudy.server";
import { lessonNoteSource } from "@/features/comeFollowMe/lessons";
import StudyCompanion, { type CompanionChapter } from "@/features/comeFollowMe/StudyCompanion";
import type { NoteSource } from "@/features/notes/journal";
import NoteSourceRegistrar from "@/features/notes/NoteSourceRegistrar";
import styles from "@/features/comeFollowMe/studyCompanion.module.css";
import { getBookLabel, getChapterHref } from "@/features/reading/scriptureCatalog";
import { scriptureAnchor, type RangeChapter } from "@/lib/cfm/cfmAnchors";
import { readGuide, readGuides, type Guide } from "@/lib/cfm/cfmGuide";
import {
  COME_FOLLOW_ME_WEEKS,
  formatWeekRange,
  getAdjacentWeek,
  getComeFollowMeWeekByStart,
  type ComeFollowMeWeek,
} from "@/lib/comeFollowMe";
import { getLocalLdsChapter } from "@/lib/ldsLocalData.server";

type Params = { params: Promise<{ weekStart: string }> };

const ATTRIBUTION = "Written in collaboration with agents";
const SOURCE_SITE = "https://www.isaacstuff.com/cfm";

export const dynamicParams = false;

export function generateStaticParams() {
  return COME_FOLLOW_ME_WEEKS.map((week) => ({ weekStart: week.start }));
}

function findGuide(week: ComeFollowMeWeek): Guide | null {
  return readGuides().find((guide) => guide.startDate === week.start) ?? null;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const week = getComeFollowMeWeekByStart((await params).weekStart);
  if (!week) return { title: "Come, Follow Me · Verse Together" };
  const guide = findGuide(week);
  if (!guide) return { title: `${week.block} · Come, Follow Me · Verse Together` };
  // The guides' original publication asks search engines not to index them; keep that here.
  return {
    title: `${guide.scripture}: ${guide.title} · Come, Follow Me · Verse Together`,
    description: guide.summary,
    robots: { index: false, follow: false },
  };
}

function WeekNav({ week }: { week: ComeFollowMeWeek }) {
  const previous = getAdjacentWeek(week, -1);
  const next = getAdjacentWeek(week, 1);
  const href = (other: ComeFollowMeWeek) => studyWeeks.includes(other.start) && !findGuide(other)
    ? studyHref(other.start) : `/come-follow-me/${other.start}`;
  return (
    <nav className={styles.weekNav} aria-label="Other weeks">
      {previous ? (
        <Link href={href(previous)} rel="prev">
          <span aria-hidden="true">←</span> {previous.block}
        </Link>
      ) : (
        <span />
      )}
      {next ? (
        <Link href={href(next)} rel="next">
          {next.block} <span aria-hidden="true">→</span>
        </Link>
      ) : null}
    </nav>
  );
}

function BackLink() {
  return (
    <Link href="/come-follow-me" className={styles.backLink}>
      <span aria-hidden="true">←</span> All lessons
    </Link>
  );
}

type HeroProps = {
  weekStart: string;
  cover: LessonCover;
  /** The quiet line above the title: the week's reading and dates. */
  meta: string[];
  title: string;
  summary?: string;
  firstChapter?: RangeChapter;
  /** What Add note links to: this lesson. */
  noteSource: NoteSource;
};

/**
 * The page head: a full-width cover fading into the week's text. The cover's credit (or a
 * generated illustration's provenance) is in the footer, not here; see CoverLine.
 */
function LessonHero({ weekStart, cover, meta, title, summary, firstChapter, noteSource }: HeroProps) {
  return (
    <header className={styles.header}>
      <div className={styles.heroArt}>
        <LessonCoverImage cover={cover} className={styles.heroImage} priority />
      </div>
      <BackLink />
      <div className={styles.heroText} id={firstChapter ? "guide-overview" : undefined}>
        <p className={styles.eyebrow}>
          {meta.map((item) => (
            <span key={item}>{item}</span>
          ))}
        </p>
        <h1 className={styles.title}>{title}</h1>
        {summary ? <p className={styles.summary}>{summary}</p> : null}
        <div className={styles.heroActions}>
          {firstChapter ? (
            <a className={`${styles.noteAction} ${styles.beginReading}`} href={`#${scriptureAnchor(firstChapter.slug, firstChapter.chapter)}`}>
              Read {firstChapter.book} {firstChapter.chapter} <span aria-hidden="true">→</span>
            </a>
          ) : null}
          {studyWeeks.includes(weekStart) ? (
            <Link className={styles.noteAction} href={studyHref(weekStart)}>Daily study</Link>
          ) : null}
          <div className="simple-hide"><LessonNoteButton source={noteSource} /></div>
        </div>
      </div>
    </header>
  );
}

/** The cover's full credit, for the footer. */
function CoverLine({ cover }: { cover: LessonCover }) {
  return (
    <p>
      Cover: <CoverCredit cover={cover} />
    </p>
  );
}

function NoGuide({ week }: { week: ComeFollowMeWeek }) {
  const ranges = week.refs.length > 0 ? week.refs : week.suggestion ? [week.suggestion.ref] : [];
  const cover = getLessonCover(week.start);
  const noteSource = lessonNoteSource(week.start, week.block);
  return (
    <section className={`page-shell ${styles.page}`} data-lesson-page>
      <LessonHero
        weekStart={week.start}
        cover={cover}
        meta={["Come, Follow Me", formatWeekRange(week)]}
        title={week.block}
        noteSource={noteSource}
      />
      <NoteSourceRegistrar {...noteSource} />
      <div className={styles.noGuide}>
        <p>{week.suggestion?.note ?? "Read this week’s scripture"}.</p>
        <ul>
          {ranges.map((range) => (
            <li key={`${range.book}-${range.from}`}>
              <Link href={getChapterHref({ volume: range.volume, book: range.book, chapter: range.from })}>
                {getBookLabel(range.volume, range.book)} {range.from}
                {range.to > range.from ? `–${range.to}` : ""}
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <footer className={styles.footer}>
        <CoverLine cover={cover} />
        <WeekNav week={week} />
      </footer>
    </section>
  );
}

export default async function ComeFollowMeWeekPage({ params }: Params) {
  const week = getComeFollowMeWeekByStart((await params).weekStart);
  if (!week) notFound();
  const guide = findGuide(week);
  if (!guide) return <NoGuide week={week} />;

  const parsed = readGuide(guide);
  if (!parsed.range) throw new Error(`Come, Follow Me: guide ${guide.slug} has no readable scripture range`);
  const { range } = parsed;

  const chapters: CompanionChapter[] = [];
  // Only the week's own chapters, each from its own book ("Jeremiah 31–33; 36–39; Lamentations 1; 3" skips
  // Jeremiah 34–35 and Lamentations 2); other chapters stay preview links.
  for (const entry of range.entries) {
    const data = await getLocalLdsChapter(entry.volume, entry.slug, entry.chapter);
    if (!data) throw new Error(`Come, Follow Me: missing ${entry.book} ${entry.chapter}`);
    chapters.push({ ...entry, verses: data.verses });
  }

  const cover = getLessonCover(week.start);
  const guideSource = lessonNoteSource(week.start, `${guide.scripture}: ${parsed.title}`);

  return (
    <section className={`page-shell-wide ${styles.page}`} data-lesson-page data-weekly-guide>
      <LessonHero
        weekStart={week.start}
        cover={cover}
        meta={[guide.scripture, guide.dateLabel]}
        title={parsed.title}
        summary={guide.summary}
        firstChapter={chapters[0]}
        noteSource={guideSource}
      />

      <NoteSourceRegistrar {...guideSource} />
      <StudyCompanion
        weeklyProse={parsed.prose}
        readerHtml={parsed.readerSections.length ? "" : parsed.readerHtml}
        readerSections={parsed.readerSections}
        toc={parsed.toc}
        chapters={chapters}
        guideId={week.start}
        guideSource={guideSource}
        inserts={guideDiagramInserts(week.start)}
        footer={
          <footer className={styles.footer}>
            <p>
              <span className={styles.attribution}>{ATTRIBUTION}</span>. Guide by {guide.author}. Scripture text is the
              King James Version from Verse Together&apos;s local library.
            </p>
            <p>
              Originally published at{" "}
              <a href={SOURCE_SITE} target="_blank" rel="noopener noreferrer">
                isaacstuff.com/cfm
              </a>
              .
            </p>
            <CoverLine cover={cover} />
            <WeekNav week={week} />
          </footer>
        }
      />
    </section>
  );
}

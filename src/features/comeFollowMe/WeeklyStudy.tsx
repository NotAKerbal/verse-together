"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowRight, faBookOpen, faChevronLeft, faChevronRight, faTableColumns, faFeather, faPeopleGroup } from "@fortawesome/free-solid-svg-icons";
import AccountControl from "@/components/AccountControl";
import { useInsightBuilder } from "@/features/insights/InsightBuilderProvider";
import { dateFromKey } from "@/features/notes/journal";
import NoteSourceRegistrar from "@/features/notes/NoteSourceRegistrar";
import { getChapterHref } from "@/features/reading/scriptureCatalog";
import { getAdjacentWeek, type ComeFollowMeWeek } from "@/lib/comeFollowMe";
import { scriptureAnchor } from "@/lib/cfm/cfmAnchors";
import { useAuth } from "@/lib/auth";
import { useSimpleMode } from "@/lib/simpleMode";
import DailyPassage from "./DailyPassage";
import { notesForStudy, studyNoteSource, studyLocation, type DailyStudyPlan } from "./dailyStudy";
import { isDailyReflection, studyHash, studyHref } from "./studyLinks";
import LessonChapters from "./LessonChapters";
import LessonPicker from "./LessonPicker";
import LessonCoverImage, { CoverCredit } from "./LessonCoverImage";
import { lessonHref, weekReading, type Lesson } from "./lessons";
import StudyReflection from "./StudyReflection";
import StudyTogether from "./StudyTogether";
import WeekNotebook from "./WeekNotebook";
import { useTodayKey } from "./useTodayKey";
import { useGuidePosition } from "./useGuidePosition";
import styles from "./weeklyStudy.module.css";

function watchHash(update: () => void) {
  const pathname = window.location.pathname;
  const routeState = window.history.state;
  function followDayLink() {
    if (window.location.pathname === pathname && window.location.hash.startsWith("#day-") &&
        routeState && window.history.state === null) {
      window.history.replaceState(routeState, "");
    }
    update();
  }
  window.addEventListener("hashchange", followDayLink);
  window.addEventListener("popstate", update);
  return () => {
    window.removeEventListener("hashchange", followDayLink);
    window.removeEventListener("popstate", update);
  };
}

function AdjacentWeek({ week, studyWeeks, delta }: { week: ComeFollowMeWeek; studyWeeks: string[]; delta: -1 | 1 }) {
  const other = getAdjacentWeek(week, delta);
  if (!other) return null;
  const label = delta < 0 ? "Previous week" : "Next week";
  return (
    <Link
      className={styles.arrow}
      href={studyWeeks.includes(other.start) ? studyHref(other.start) : lessonHref(other.start)}
      aria-label={`${label}, ${other.block}`}
      title={`${label} · ${other.block}`}
      prefetch={false}
    >
      <FontAwesomeIcon icon={delta < 0 ? faChevronLeft : faChevronRight} aria-hidden="true" />
    </Link>
  );
}

const sections = [
  { key: "daily", name: "Daily study", icon: faBookOpen },
  { key: "notebook", name: "My week", icon: faFeather },
  { key: "together", name: "Family & class", icon: faPeopleGroup },
] as const;

type Props = {
  lesson: Lesson;
  plan: DailyStudyPlan;
  studyWeeks: string[];
  homeToday?: string;
};

export default function WeeklyStudy({ lesson, plan, studyWeeks, homeToday }: Props) {
  const { start, days } = plan;
  const today = useTodayKey(homeToday);
  const hash = useSyncExternalStore(watchHash, () => window.location.hash, () => "");
  const [simple] = useSimpleMode();
  const { day, section: selected } = studyLocation(plan, today, hash);
  const section = simple && selected === "notebook" ? "daily" : selected;
  const sectionName = sections.find((item) => item.key === section)!.name;
  const reading = section === "daily" ? day.read.label : lesson.scripture;
  const location = homeToday && !hash.startsWith("#day-") ? "Come, Follow Me" : `${sectionName} · ${reading}`;
  const [comparison, setComparison] = useState<string | null>(null);
  const compare = comparison === day.date;
  const { user, loading } = useAuth();
  const { drafts, draftsLoaded } = useInsightBuilder();
  const readings = useMemo(() => lesson.week ? weekReading(lesson.week) : [], [lesson.week]);
  const position = useGuidePosition(start, readings);
  const notes = useMemo(() => loading ? [] : notesForStudy(drafts, plan, readings), [drafts, loading, plan, readings]);
  const source = studyNoteSource(day, section);
  const { week, cover, guide } = lesson;
  if (!week) return null;
  const current = today && week.start <= today && today <= week.end;
  const dateLabel = dateFromKey(day.date).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  const contextHref = guide
    ? `${lessonHref(start)}#${scriptureAnchor(day.read.book, day.read.chapter, day.read.first, day.read.last)}`
    : `${getChapterHref(day.read)}#v-${day.read.first}`;
  return (
    <div className={styles.week}>
      <title>{`${location} · Verse Together`}</title>
      <NoteSourceRegistrar {...source} />
      <header className={styles.hero}>
        <div className={styles.landscape}>
          <LessonCoverImage cover={cover} className={styles.art} priority />
        </div>
        <div className={styles.mobileAccount}><AccountControl variant="page" /></div>
        <div className={styles.heroText}>
          <div className={styles.period}>
            <AdjacentWeek week={week} studyWeeks={studyWeeks} delta={-1} />
            <LessonPicker studyWeeks={studyWeeks} start={start} label={lesson.dateLabel} />
            <AdjacentWeek week={week} studyWeeks={studyWeeks} delta={1} />
          </div>
          {homeToday ? <h2 className={styles.title}>{plan.theme ?? lesson.title}</h2> : <h1 className={styles.title}>{plan.theme ?? lesson.title}</h1>}
          <LessonChapters ranges={readings} weekStart={start} label="Read the chapters" />
          <div className={styles.heroLinks}>
            {guide ? (
              <Link href={lessonHref(start)} prefetch={false} className={styles.guideLink}>
                Full study guide <FontAwesomeIcon icon={faArrowRight} aria-hidden="true" />
              </Link>
            ) : null}
            {guide && position ? (
              <Link href={`${lessonHref(start)}#${position.anchor}`} prefetch={false} className={styles.textLink}>
                Continue at {position.label}
              </Link>
            ) : null}
            {!homeToday ? <Link href="/come-follow-me" className={styles.textLink}>{current ? "All lessons" : "This week"}</Link> : null}
          </div>
        </div>
        {cover.kind === "painting" ? <details className={styles.credit}><summary>Artwork</summary><CoverCredit cover={cover} /></details> : null}
      </header>

      <div className={styles.sections} role="group" aria-label="Ways to study">
        {sections.map((item) => (
          <button
            key={item.key} type="button" aria-pressed={section === item.key}
            onClick={() => { window.location.hash = studyHash(day.date, item.key); }}
            className={item.key === "notebook" ? "simple-hide" : undefined}
          >
            <FontAwesomeIcon icon={item.icon} aria-hidden="true" />
            {item.name}
          </button>
        ))}
      </div>

      <div hidden={section !== "daily"} className={styles.daily}>
        <nav className={styles.days} aria-label="Choose a study day">
          {days.map((entry) => {
            const { date } = entry;
            const number = dateFromKey(date);
            const label = number.toLocaleDateString("en-US", { month: "long", day: "numeric", weekday: "long" });
            const hasNote = !simple && notes.some((note) => isDailyReflection(note.source, date));
            return (
              <a key={date} href={`#day-${date}`} aria-current={date === day.date ? "date" : undefined}
                data-today={today === date} aria-label={`${label}${today === date ? ", today" : ""}${hasNote ? ", reflection saved" : ""}`}
                onClick={() => setComparison(null)}>
                <span>{number.toLocaleDateString("en-US", { weekday: "short" })}</span>
                <strong>{number.getDate()}</strong>
                {hasNote ? <span className={`simple-hide ${styles.dot}`} aria-hidden="true" /> : null}
              </a>
            );
          })}
        </nav>
        <div className={styles.headline}>
          <div aria-live="polite" aria-atomic="true">
            <p className={styles.kicker}><time dateTime={day.date}>{day.date === today ? "Today · " : ""}{dateLabel}</time></p>
            <h2 className={styles.dailyTitle}>{day.title}</h2>
          </div>
          <button type="button" className={styles.compare} aria-expanded={compare}
            onClick={() => setComparison(compare ? null : day.date)}>
            <FontAwesomeIcon icon={faTableColumns} aria-hidden="true" />
            {compare ? "Close comparison" : `Compare ${day.compare.label}`}
          </button>
        </div>
        <div className={styles.spread} data-compare={compare}>
          <div className={styles.primary}>
            <DailyPassage passage={day.read} key={day.read.label} />
            <Link className={styles.textLink} href={contextHref} prefetch={false}>
              {guide ? "Read in the guide" : "Read the chapter"} <FontAwesomeIcon icon={faArrowRight} aria-hidden="true" />
            </Link>
          </div>
          {compare ? <div className={styles.secondary}><DailyPassage passage={day.compare} key={day.compare.label} /></div> : null}
          <StudyReflection key={user?.id ?? "device"} day={day} notes={notes} />
        </div>
      </div>

      {section === "notebook" ? <WeekNotebook notes={notes} loaded={draftsLoaded && !loading} readings={readings} plan={plan} /> : null}
      {section === "together" ? <StudyTogether plan={plan} guideReadings={guide ? readings : []} /> : null}
      <footer className={styles.about}>Daily selections and prompts prepared with AI for Verse Together. This is an independent study aid.</footer>
    </div>
  );
}

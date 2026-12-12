"use client";

import { useRouter } from "next/navigation";
import { faChevronDown } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { COME_FOLLOW_ME_WEEKS, type ComeFollowMeWeek } from "@/lib/comeFollowMe";
import { formatLessonDates, lessonHref } from "./lessons";
import { studyHref } from "./dailyStudy";
import styles from "./weeklyStudy.module.css";

const months: Record<string, ComeFollowMeWeek[]> = {};
for (const week of COME_FOLLOW_ME_WEEKS) {
  (months[week.start.slice(0, 7)] ??= []).push(week);
}

function monthLabel(key: string) {
  return new Date(key + "-01T12:00:00").toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

type Props = { studyWeeks: string[]; start?: string; label?: string };

export default function LessonPicker({ studyWeeks, start, label = "Choose a week" }: Props) {
  const router = useRouter();
  return (
    <label className={styles.picker}>
      <span aria-hidden="true">{label}</span>
      <FontAwesomeIcon icon={faChevronDown} aria-hidden="true" />
      <select
        value={start ?? ""}
        aria-label="Choose a lesson week"
        onChange={(event) => {
          const date = event.target.value;
          router.push(studyWeeks.includes(date) ? studyHref(date) : lessonHref(date));
        }}
      >
        {!start ? <option value="" disabled>{label}</option> : null}
        {Object.entries(months).map(([month, weeks]) => (
          <optgroup key={month} label={monthLabel(month)}>
            {weeks.map((week) => (
              <option key={week.start} value={week.start}>
                {formatLessonDates(week.start, week.end)} · {week.block}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

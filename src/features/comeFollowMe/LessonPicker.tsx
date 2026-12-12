"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { faChevronDown } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { COME_FOLLOW_ME_WEEKS, type ComeFollowMeWeek } from "@/lib/comeFollowMe";
import { formatLessonDates, lessonHref } from "./lessons";
import { studyHref } from "./studyLinks";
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
  const [selected, setSelected] = useState(start ?? "");
  const choice = selected !== start && COME_FOLLOW_ME_WEEKS.find((week) => week.start === selected);
  return (
    <form className={styles.chooseWeek} onSubmit={(event) => {
      event.preventDefault();
      if (!choice) return;
      router.push(studyWeeks.includes(selected) ? studyHref(selected) : lessonHref(selected));
      setSelected(start ?? "");
    }}>
      <label className={styles.picker}>
        <span aria-hidden="true">{choice ? formatLessonDates(choice.start, choice.end) : label}</span>
        <FontAwesomeIcon icon={faChevronDown} aria-hidden="true" />
        <select
          value={selected}
          aria-label="Choose a lesson week"
          onChange={(event) => setSelected(event.target.value)}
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
      {choice ? <button type="submit" aria-label={`Open ${choice.block}`}>Open</button> : null}
    </form>
  );
}

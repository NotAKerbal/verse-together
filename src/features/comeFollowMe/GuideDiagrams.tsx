import { faChevronDown } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import Link from "next/link";
import type { ComponentType, ReactNode } from "react";
import { getChapterHref } from "@/features/reading/scriptureCatalog";
import { buildShareUrl } from "@/lib/passageShare";
import {
  CandlestickAndOlives,
  CleanGarments,
  EphahBasket,
  FlyingScroll,
  FourChariots,
  HornsAndCarpenters,
  HorsesAmongMyrtles,
  HumbleWalk,
  JusticeScale,
  MeasuringLine,
  MercyBread,
} from "./guideDiagramArt";
import type { CompanionInsert } from "./StudyCompanion";
import styles from "./guideDiagrams.module.css";

type VerseRef = {
  volume: "oldtestament" | "newtestament";
  book: string;
  label: string;
  chapter: number;
  first: number;
  last?: number;
};

function refText({ label, chapter, first, last }: VerseRef) {
  return `${label} ${chapter}:${first}${last && last > first ? `–${last}` : ""}`;
}

function VerseLink({ verse }: { verse: VerseRef }) {
  const last = verse.last && verse.last > verse.first ? verse.last : verse.first;
  const verses = Array.from({ length: last - verse.first + 1 }, (_, index) => verse.first + index);
  const href = buildShareUrl({ volume: verse.volume, book: verse.book, chapter: verse.chapter, verses });
  return (
    <Link href={href} className={styles.ref}>
      {refText(verse)}
    </Link>
  );
}

function chapterHref(book: string, chapter: number) {
  return getChapterHref({ volume: "oldtestament", book, chapter });
}

function micah(chapter: number, first: number, last?: number): VerseRef {
  return { volume: "oldtestament", book: "micah", label: "Micah", chapter, first, last };
}

function zechariah(chapter: number, first: number, last?: number): VerseRef {
  return { volume: "oldtestament", book: "zechariah", label: "Zechariah", chapter, first, last };
}

function Chevron() {
  return <FontAwesomeIcon icon={faChevronDown} aria-hidden="true" className={styles.chevron} />;
}

function DiagramDisclosure({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <details className={styles.diagram} data-diagram={id} open>
      <summary className={styles.diagramSummary}>
        <span className={styles.diagramTitle}>{title}</span>
        <Chevron />
      </summary>
      <div className={styles.diagramBody}>{children}</div>
    </details>
  );
}

type Artwork = { name: string; width: number; height: number; alt: string };

const OFFERINGS_ART: Artwork = {
  name: "micah-offerings",
  width: 1120,
  height: 434,
  alt: "A calf beside a stone altar, a flock of rams, and three jars pouring rivers of oil.",
};

const LAMPSTAND_ART: Artwork = {
  name: "zechariah-lampstand",
  width: 960,
  height: 640,
  alt: "A golden lampstand with seven lit lamps between two olive trees.",
};

function DiagramArt({ art }: { art: Artwork }) {
  return (
    <picture className={styles.art}>
      <source srcSet={`/cfm/diagrams/${art.name}-dark.webp`} media="(prefers-color-scheme: dark)" />
      <img src={`/cfm/diagrams/${art.name}-light.webp`} width={art.width} height={art.height} alt={art.alt} loading="lazy" decoding="async" />
    </picture>
  );
}

const OFFERS = ["Calves of a year old", "Thousands of rams", "Ten thousands of rivers of oil"];

const REQUIRES: Array<{ label: string; gloss?: string; Art: ComponentType }> = [
  { label: "Do justly", Art: JusticeScale },
  { label: "Love mercy", gloss: "or kindness", Art: MercyBread },
  { label: "Walk humbly with thy God", Art: HumbleWalk },
];

export function MicahRequiresDiagram() {
  return (
    <DiagramDisclosure id="micah-6-8" title="What doth the Lord require of thee?">
      <section className={styles.part} aria-labelledby="micah-6-8-offered">
        <p className={styles.partLabel}>
          <span id="micah-6-8-offered">Proposed offerings</span>
          <VerseLink verse={micah(6, 6, 7)} />
        </p>
        <DiagramArt art={OFFERINGS_ART} />
        <ol className={styles.offers} role="list">
          {OFFERS.map((caption) => (
            <li key={caption} className={styles.caption}>
              {caption}
            </li>
          ))}
        </ol>
        <p className={styles.firstborn}>My firstborn for my transgression?</p>
      </section>
      <section className={`${styles.part} ${styles.required}`} aria-labelledby="micah-6-8-required">
        <p className={styles.partLabel}>
          <span id="micah-6-8-required">Required</span>
          <VerseLink verse={micah(6, 8)} />
        </p>
        <ul className={styles.practices} role="list">
          {REQUIRES.map(({ label, gloss, Art }) => (
            <li key={label}>
              <Art />
              <span className={styles.practiceLabel}>
                {label}
                {gloss ? <span className={styles.gloss}> {gloss}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <details className={styles.aside}>
        <summary>
          <span>Mercy, Hebrew ḥesed</span>
          <Chevron />
        </summary>
        <p>
          Loyal covenant kindness, the mercy the Lord Himself delights in. <VerseLink verse={micah(7, 18)} />
        </p>
      </details>
      <p className={styles.note}>
        Worship the Lord asks for is meant to go with justice, mercy and a humble walk, not to stand in for them.{" "}
        <VerseLink verse={{ volume: "newtestament", book: "matthew", label: "Matthew", chapter: 23, first: 23 }} />
      </p>
    </DiagramDisclosure>
  );
}

type Vision = {
  name: string;
  gloss?: string;
  meaning: string;
  verse: VerseRef;
  hebrew?: string;
  optional?: boolean;
  art?: Artwork;
  Art: ComponentType;
};

const VISIONS: Vision[] = [
  { name: "Horses among the myrtles", meaning: "The Lord returns to Jerusalem with mercies.", verse: zechariah(1, 7, 17), Art: HorsesAmongMyrtles },
  { name: "Horns and carpenters", meaning: "The powers that scattered Judah are cast down.", verse: zechariah(1, 18, 21), hebrew: "2:1–4", Art: HornsAndCarpenters },
  { name: "Measuring line", meaning: "The Lord will be a wall of fire round about.", verse: zechariah(2, 1, 13), hebrew: "2:5–17", Art: MeasuringLine },
  { name: "Clean garments", meaning: "Joshua’s filthy garments are taken away through the Branch.", verse: zechariah(3, 1, 10), Art: CleanGarments },
  { name: "Candlestick and olive trees", meaning: "Not by might, nor by power, but by my spirit.", verse: zechariah(4, 1, 14), art: LAMPSTAND_ART, Art: CandlestickAndOlives },
  { name: "Flying scroll", gloss: "KJV “flying roll”", meaning: "Stealing and false swearing are condemned.", verse: zechariah(5, 1, 4), optional: true, Art: FlyingScroll },
  { name: "Woman in the ephah", meaning: "Wickedness is carried out of the land.", verse: zechariah(5, 5, 11), optional: true, Art: EphahBasket },
  { name: "Four chariots", meaning: "The Lord’s power goes forth through all the earth.", verse: zechariah(6, 1, 8), optional: true, Art: FourChariots },
];

const ZECHARIAH_ACCORDION = "cfm-2026-12-07-zechariah-visions";

function VisionTile({ vision, number }: { vision: Vision; number: number }) {
  const { Art } = vision;
  return (
    <li className={styles.tile} data-optional={vision.optional ? "" : undefined}>
      <details name={ZECHARIAH_ACCORDION}>
        <summary>
          <span className={styles.plate}>
            <Art />
          </span>
          <span className={styles.tileName}>
            <span className={styles.number}>{number}</span>
            <span>
              {vision.name}
              {vision.optional ? <span className="sr-only"> (optional)</span> : null}
            </span>
            <Chevron />
          </span>
        </summary>
        <div className={styles.tileDetail}>
          {vision.art ? <DiagramArt art={vision.art} /> : null}
          <p className={styles.meaning}>{vision.meaning}</p>
          <p className={styles.links}>
            <VerseLink verse={vision.verse} />
            {vision.hebrew ? <span className={styles.gloss}>Hebrew {vision.hebrew}</span> : null}
            {vision.gloss ? <span className={styles.gloss}>{vision.gloss}</span> : null}
          </p>
        </div>
      </details>
    </li>
  );
}

export function ZechariahVisionsDiagram() {
  return (
    <DiagramDisclosure id="zechariah-visions" title="Zechariah’s eight night visions">
      <ol className={styles.sheet} role="list">
        {VISIONS.map((vision, index) => (
          <VisionTile key={vision.name} vision={vision} number={index + 1} />
        ))}
      </ol>
      <p className={styles.legend}>
        <span className={styles.swatch} aria-hidden="true" />
        <span>Optional</span>
        <Link href={chapterHref("zechariah", 5)} className={styles.ref}>Zechariah 5</Link>
        <Link href={chapterHref("zechariah", 6)} className={styles.ref}>Zechariah 6</Link>
      </p>
    </DiagramDisclosure>
  );
}

const DIAGRAMS = [
  { weekStart: "2026-11-30", id: "micah-6-8", slug: "micah", chapter: 6, afterVerse: 8, Diagram: MicahRequiresDiagram },
  { weekStart: "2026-12-07", id: "zechariah-visions", slug: "zechariah", chapter: 1, afterVerse: 6, Diagram: ZechariahVisionsDiagram },
];

export function guideDiagramInserts(weekStart: string): CompanionInsert[] {
  return DIAGRAMS.filter((entry) => entry.weekStart === weekStart).map(({ id, slug, chapter, afterVerse, Diagram }) => ({
    id,
    slug,
    chapter,
    afterVerse,
    node: <Diagram key={id} />,
  }));
}

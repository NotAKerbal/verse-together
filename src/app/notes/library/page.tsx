import { Suspense } from "react";
import NoteLibrary from "@/features/library/NoteLibrary";

export const metadata = { title: "Library · Journal · Verse Together" };

export default function NotesLibraryPage() {
  return (
    <section className="page-shell-wide pb-8 lg:pb-0">
      <Suspense fallback={null}>
        <NoteLibrary />
      </Suspense>
    </section>
  );
}

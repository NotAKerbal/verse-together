import NotesWorkspace from "@/components/NotesWorkspace";

export const metadata = { title: "Journal · Verse Together" };

export default function NotesPage() {
  return (
    <section className="page-shell-wide pb-8 lg:pb-0">
      <NotesWorkspace />
    </section>
  );
}

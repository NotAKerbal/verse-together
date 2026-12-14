import type { Metadata } from "next";
import { fetchTalkDetails } from "@/lib/talks";
import TalkView from "@/components/TalkView";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  try {
    const talk = await fetchTalkDetails(id);
    return { title: `Talk · ${talk.title || id} · Verse Together` };
  } catch {
    return { title: `Talk · ${id} · Verse Together` };
  }
}

export default async function TalkPage({ params }: Params) {
  const { id } = await params;
  const talk = await fetchTalkDetails(id);
  return <TalkView talk={talk} />;
}



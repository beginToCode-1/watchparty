import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'About — WatchParty' };

const VALUES = [
  {
    title: 'Made for friends, not feeds',
    body: 'No ads, no recommendations, no public rooms. A room exists only for the people who have its code.',
  },
  {
    title: 'Your accounts stay yours',
    body: 'For streaming services, everyone watches through their own subscription. WatchParty only keeps the play button in sync; it never shares or records the video.',
  },
  {
    title: 'Private by default',
    body: 'Voice and video go straight between the people in the room. Rooms and their chat disappear on their own after a day.',
  },
] as const;

export default function AboutPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 pb-16 pt-12 sm:px-6 sm:pt-20">
      <p className="badge bg-screen/15 text-screen">About</p>
      <h1 className="mt-4 text-[clamp(2rem,5vw,3.25rem)] font-bold leading-[1.08] tracking-display">
        Movie night, even when you&apos;re miles apart.
      </h1>
      <div className="mt-6 space-y-4 text-[17px] leading-relaxed text-zinc-300">
        <p>
          WatchParty started with a simple problem: watching something &quot;together&quot; over a call meant someone
          counting down &quot;3, 2, 1, play&quot;, and someone else always being ten seconds behind.
        </p>
        <p>
          So we built a room where play, pause and seek reach everyone at once, the room waits when a friend&apos;s
          connection stalls, and you can talk, chat and throw emoji at the screen while you watch.
        </p>
      </div>

      <section className="mt-12 grid gap-4" aria-label="What we care about">
        {VALUES.map((v) => (
          <article key={v.title} className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-5">
            <h2 className="text-[15px] font-semibold tracking-title">{v.title}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{v.body}</p>
          </article>
        ))}
      </section>

      <div className="mt-12 flex flex-wrap gap-3">
        <Link href="/login?mode=signup" className="btn-primary px-5 py-3 text-[15px]">
          Create an account
        </Link>
        <Link href="/privacy" className="btn-ghost px-5 py-3 text-[15px]">
          How we handle your data
        </Link>
      </div>
    </main>
  );
}

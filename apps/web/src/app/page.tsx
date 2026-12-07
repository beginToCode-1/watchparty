import Link from 'next/link';
import { HomeActions } from '@/components/HomeActions';

const STEPS = [
  { n: '1', title: 'Create a room', body: 'Paste a link (or pick it later) and get a six-character code.' },
  { n: '2', title: 'Send the code', body: 'Friends log in, type the code, and land in the same room.' },
  { n: '3', title: 'Press play', body: 'Play, pause and seek reach everyone. Chat, react and talk while you watch.' },
] as const;

const MODES = [
  {
    mode: 'A',
    title: 'In-app player',
    body: 'YouTube, HLS streams, video files and local files play right here, kept within a frame or two of each other.',
  },
  {
    mode: 'B',
    title: 'Streaming services',
    body: 'Prime Video, Disney+, Max and friends: everyone uses their own account and the WatchParty extension keeps you in sync.',
  },
  {
    mode: 'C',
    title: 'Share a tab',
    body: 'Anything else: one person shares a browser tab in 1080p60 with sound, everyone else watches the stream.',
  },
] as const;

const FEATURES = [
  { icon: '💬', title: 'Chat with timestamps', body: 'Type @12:34 and anyone can click it to jump there.' },
  { icon: '🎙️', title: 'Voice and video', body: 'Talk and see each other in a strip under the movie, up to 12 people.' },
  { icon: '🍿', title: 'Shared queue', body: 'Line up the next episode so nobody has to go find it.' },
  { icon: '⏳', title: 'Waits for buffering', body: "When someone's connection stalls, the room pauses until they catch up." },
] as const;

export default function HomePage() {
  return (
    <main className="mx-auto max-w-6xl px-4 pb-16 pt-12 sm:px-6 sm:pt-20">
      <section className="max-w-3xl">
        <p className="badge bg-screen/15 text-screen">Watch together · voice · chat</p>
        <h1 className="mt-4 text-[clamp(2.25rem,6vw,4.25rem)] font-bold leading-[1.04] tracking-display">
          The same moment,
          <br />
          <span className="text-screen">on every screen.</span>
        </h1>
        <p className="mt-5 max-w-xl text-[17px] leading-relaxed text-zinc-400">
          Paste a link, share a six-character code, and press play. Pauses, seeks and buffering follow everyone in the
          room.
        </p>
      </section>

      <section className="mt-10" aria-label="Start watching">
        <HomeActions />
      </section>

      <section className="mt-20" aria-labelledby="how">
        <h2 id="how" className="text-2xl font-semibold tracking-title">
          How it works
        </h2>
        <ol className="mt-6 grid gap-4 sm:grid-cols-3">
          {STEPS.map((s) => (
            <li key={s.n} className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-5">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-screen font-mono text-sm font-bold text-ink-950">
                {s.n}
              </span>
              <h3 className="mt-3 text-[15px] font-semibold tracking-title">{s.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mt-16" aria-labelledby="modes">
        <h2 id="modes" className="text-2xl font-semibold tracking-title">
          Works with what you watch
        </h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          {MODES.map((m) => (
            <article key={m.mode} className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-5">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-white/[0.06] font-mono text-sm font-bold text-screen">
                {m.mode}
              </span>
              <h3 className="mt-3 text-[15px] font-semibold tracking-title">{m.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{m.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Features">
        {FEATURES.map((f) => (
          <article key={f.title} className="rounded-2xl border border-white/[0.06] bg-white/[0.02] p-5">
            <span aria-hidden className="text-2xl">
              {f.icon}
            </span>
            <h3 className="mt-2 text-[15px] font-semibold tracking-title">{f.title}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{f.body}</p>
          </article>
        ))}
      </section>

      <p className="mt-16 text-sm text-zinc-400">
        Curious who&apos;s behind this?{' '}
        <Link href="/about" className="text-screen hover:underline">
          Read about WatchParty
        </Link>
        .
      </p>
    </main>
  );
}

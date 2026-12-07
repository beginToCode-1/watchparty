import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Privacy — WatchParty' };

const SECTIONS = [
  {
    title: 'What we store about you',
    items: [
      'Your email address and display name.',
      'Your password, only as a one-way scrypt hash (nobody can read it back), or your Google account ID if you sign in with Google.',
      'When your account was created and when you last logged in.',
    ],
  },
  {
    title: 'What we keep only for a while',
    items: [
      'Rooms, their chat messages, queue and playback position live in memory and expire automatically, at the latest one day after the room was last used.',
      'Login sessions expire after 30 days, or when you log out.',
    ],
  },
  {
    title: 'What we never see',
    items: [
      'Voice, camera and screen sharing go directly between the people in a room (peer to peer). When a direct link is impossible they pass through our relay server encrypted, and are never recorded.',
      'Videos you play from your own computer stream from your browser to your friends, not to us.',
      'Your streaming-service logins. The browser extension only reads and controls the video player on the page you are watching.',
    ],
  },
  {
    title: 'Cookies',
    items: [
      'One login cookie, needed to keep you signed in. No advertising, analytics or tracking cookies, and nothing is sold or shared.',
    ],
  },
  {
    title: 'Deleting your data',
    items: ['Ask the site owner and your account will be deleted, together with everything listed above.'],
  },
] as const;

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 pb-16 pt-12 sm:px-6 sm:pt-20">
      <h1 className="text-[clamp(2rem,5vw,3rem)] font-bold tracking-display">Privacy</h1>
      <p className="mt-3 text-zinc-400">Short version: we keep what we need to log you in, and nothing about what you watch.</p>
      {SECTIONS.map((s) => (
        <section key={s.title} className="mt-10">
          <h2 className="text-lg font-semibold tracking-title">{s.title}</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-[15px] leading-relaxed text-zinc-300">
            {s.items.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}

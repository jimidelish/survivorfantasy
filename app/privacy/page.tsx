import type { Metadata } from "next";

// Google requires a public privacy page before it lets people outside a test
// list sign in. Keep it true: update it if sign-in starts storing more.
export const metadata: Metadata = { title: "Privacy | Survivor Fantasy Draft" };

const SECTIONS: { heading: string; text: string[] }[] = [
  {
    heading: "What we get from Google",
    text: [
      "If you sign in with Google, we receive your name, email address, profile picture and Google account ID. We use them only to sign you in and recognise you next time. New players start with their Google first name as their player name, and can change it.",
      "We can't see your Google password, contacts, email or files.",
      "If you choose a password instead, we keep only a scrambled version of it that nobody can read, admins included.",
    ],
  },
  {
    heading: "What else we keep",
    text: [
      "Your player name, the games you're in, your picks, your rule votes and which episodes you've marked as watched. Our sign-in service also keeps basic records, such as when you signed in.",
    ],
  },
  {
    heading: "Who can see it",
    text: [
      "People in your games can see your player name, scores and picks. Signed-in players can see rule votes after casting their own. Admins can see every game. Unless you connect Google, your player name also appears on the sign-in page. Your email address and Google picture aren't shown to other players.",
      "We don't sell your information or use it for advertising. It's stored with Supabase (database and sign-in), and the site runs on Vercel. Some survivor photos load from other websites.",
    ],
  },
  {
    heading: "Cookies",
    text: [
      "We use cookies and browser storage only to keep you signed in and remember which game you're viewing. There are no ads or tracking.",
    ],
  },
  {
    heading: "Deleting your information",
    text: [
      "We keep your information while the league is running. To have it deleted, or to ask a question, contact the person who invited you to the game. You can also remove this app's access in your Google account settings.",
    ],
  },
];

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="font-display text-3xl font-semibold">Privacy</h1>
      <p className="mt-2 text-sm text-muted">Last updated December 19, 2026</p>
      <p className="mt-4">
        Survivor Fantasy Draft is a private, non-commercial game for groups of friends.
      </p>
      {SECTIONS.map((s) => (
        <section key={s.heading} className="mt-8">
          <h2 className="font-display text-xl font-semibold text-gold">{s.heading}</h2>
          {s.text.map((t) => (
            <p key={t} className="mt-2">
              {t}
            </p>
          ))}
        </section>
      ))}
    </div>
  );
}

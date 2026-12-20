"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AppUser, Season, LOCAL_STORAGE_KEY } from "@/lib/types";
import { storeUser } from "@/lib/currentUser";
import { switchGame, useGames } from "@/lib/useGames";

function NavLink({ href, label }: { href: string; label: string }) {
  const pathname = usePathname();
  const active = pathname === href;
  return (
    <Link
      href={href}
      className={`text-xs tracking-wide transition-colors sm:text-sm ${
        active ? "text-ember" : "text-parchment/80 hover:text-parchment"
      }`}
    >
      {label}
    </Link>
  );
}

export default function NavBar() {
  const router = useRouter();
  const [user, setUser] = useState<AppUser | null>(null);
  const [season, setSeason] = useState<Season | null>(null);
  const games = useGames(user);

  useEffect(() => {
    function syncUser() {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (!raw) {
        setUser(null);
        return;
      }
      try {
        setUser(JSON.parse(raw));
      } catch {
        // ignore malformed storage
      }
    }

    syncUser();
    fetch("/api/seasons/current")
      .then((r) => (r.ok ? r.json() : null))
      .then(setSeason)
      .catch(() => {});

    // Picks up a same-tab user switch from the login page (see
    // storeUser) — localStorage's own "storage" event doesn't fire here.
    window.addEventListener("survivor-fantasy-user-changed", syncUser);
    return () => window.removeEventListener("survivor-fantasy-user-changed", syncUser);
  }, []);

  // The server's session decides who's signed in, so bring the browser's copy
  // in line with it when the app opens.
  useEffect(() => {
    const before = localStorage.getItem(LOCAL_STORAGE_KEY);
    fetch("/api/session")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(({ user: sessionUser }: { user: AppUser | null }) => {
        // Someone may have signed in or out while this was loading.
        if (localStorage.getItem(LOCAL_STORAGE_KEY) !== before) return;
        if (JSON.stringify(sessionUser) === (before ?? "null")) return;
        storeUser(sessionUser);
        if (!sessionUser) router.push("/login?error=signed_out");
      })
      .catch(() => {});
  }, [router]);

  return (
    <header className="border-b border-surface2 bg-surface/60">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <Link href="/" className="font-display text-lg font-semibold text-parchment sm:text-xl">
          Survivor Fantasy Draft{season ? ` — Season ${season.number}` : ""}
        </Link>
        <nav className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <NavLink href="/" label="Home" />
          <NavLink href="/picks" label="My Picks" />
          <NavLink href="/scores" label="Scores" />
          {user && <NavLink href="/stats" label="Stats" />}
          <NavLink href="/scoring" label="Scoring Guide" />
          {user && <NavLink href="/events" label="Episode Events" />}
          {user && <NavLink href="/vote" label="Vote" />}
          {user?.is_admin && <NavLink href="/admin" label="Admin" />}
          {games?.current && games.games.length > 1 && (
            <select
              aria-label="Game"
              value={games.current.id}
              onChange={(e) => switchGame(e.target.value)}
              className="max-w-[9rem] rounded-full border border-surface2 bg-surface px-3 py-1 text-xs"
            >
              {games.games.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          )}
          <Link
            href="/login"
            className="rounded-full border border-gold/50 px-3 py-1 text-xs text-gold hover:bg-gold/10"
          >
            {user ? user.name : "Sign in"}
          </Link>
        </nav>
      </div>
    </header>
  );
}

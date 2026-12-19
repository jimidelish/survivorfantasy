"use client";

import { useEffect, useState } from "react";
import GoogleButton from "@/components/GoogleButton";

// A personal link: /connect#<token>. Connects an existing player to their
// Google account — see app/api/admin/player-links/route.ts.
export default function ConnectPage() {
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => setToken(window.location.hash.slice(1)), []);

  if (token === null) return null;
  return (
    <div className="mx-auto max-w-md">
      <h1 className="font-display text-3xl font-semibold">Connect your account</h1>
      {token ? (
        <>
          <p className="mt-2 text-sm text-muted">
            Choose the Google account you want to play with. Your picks, scores and votes stay with
            you, and from then on only that account can sign in as you.
          </p>
          <div className="mt-6">
            <GoogleButton link={token} />
          </div>
        </>
      ) : (
        <p className="mt-2 text-sm text-muted">
          This link is incomplete. Copy the whole link you were sent, or ask for a new one.
        </p>
      )}
    </div>
  );
}

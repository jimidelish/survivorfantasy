"use client";

import { useState } from "react";
import { goToGoogle } from "@/lib/currentUser";

export default function GoogleButton({
  label = "Continue with Google",
  link,
  join,
}: {
  label?: string;
  link?: string;
  join?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function go() {
    setBusy(true);
    const message = await goToGoogle({ link, join });
    if (message) {
      setError(message);
      setBusy(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={go}
        disabled={busy}
        className="w-full rounded-md bg-parchment px-5 py-3 font-medium text-jungle hover:opacity-90 disabled:opacity-40"
      >
        {busy ? "Opening Google…" : label}
      </button>
      {error && <p className="mt-2 text-sm text-ember">{error}</p>}
    </div>
  );
}

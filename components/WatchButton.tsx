"use client";

import { Watch } from "@/lib/useWatchProgress";

// "I've watched Episode N" for the next aired episode the user hasn't seen.
// Renders nothing when they're caught up.
export default function WatchButton({ watch }: { watch: Watch }) {
  const episode = watch.progress?.nextEpisode;
  return (
    <>
      {episode && (
        <button
          type="button"
          onClick={watch.markWatched}
          disabled={watch.saving}
          className="shrink-0 rounded-md bg-ember px-4 py-2 text-sm font-medium text-jungle hover:opacity-90 disabled:opacity-40"
        >
          {watch.saving ? "Saving…" : `I've watched Episode ${episode}`}
        </button>
      )}
      {watch.error && <p className="text-sm text-rust">{watch.error}</p>}
    </>
  );
}

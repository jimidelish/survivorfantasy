"use client";

import { Watch } from "@/lib/useWatchProgress";

// For someone who watched before an admin marked their game. Renders nothing
// when they're caught up.
export default function WatchLink({ watch }: { watch: Watch }) {
  const episode = watch.progress?.nextEpisode;
  return (
    <>
      {episode && (
        <span className="text-sm text-muted">
          Already watched Episode {episode}?{" "}
          <button
            type="button"
            onClick={watch.markWatched}
            disabled={watch.saving}
            className="underline hover:text-parchment disabled:opacity-40"
          >
            {watch.saving ? "Saving…" : "Show results"}
          </button>
        </span>
      )}
      {watch.error && <span className="text-sm text-rust">{watch.error}</span>}
    </>
  );
}

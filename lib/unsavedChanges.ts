"use client";

import { useEffect } from "react";

const MESSAGE = "You have unsaved picks. Leave without saving them?";
let unsaved = false;

// Asks before throwing away unsaved work. True = go ahead. Call it before
// anything that reloads the page or swaps its data.
export function confirmLeave(): boolean {
  if (!unsaved) return true;
  if (!window.confirm(MESSAGE)) return false;
  unsaved = false; // so closing the page doesn't ask again
  return true;
}

// Warns before closing the page or following a link while `dirty`. The
// browser's Back button can't be caught inside the app.
export function useUnsavedChanges(dirty: boolean) {
  useEffect(() => {
    unsaved = dirty;
    if (!dirty) return;

    const onUnload = (e: BeforeUnloadEvent) => {
      if (unsaved) e.preventDefault();
    };
    // Runs before Next's own link handling.
    const onClick = (e: MouseEvent) => {
      const link = (e.target as Element).closest?.("a[href]");
      const newTab = e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey;
      if (!link || newTab || link.getAttribute("target") === "_blank") return;
      if (confirmLeave()) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      unsaved = false;
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);
}

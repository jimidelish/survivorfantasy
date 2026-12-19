import { AppUser, LOCAL_STORAGE_KEY } from "./types";

// The browser's copy of who's signed in, for the UI only. The server goes by
// the session cookie (lib/session.ts). NavBar keeps the two in step.
export function storeUser(user: AppUser | null) {
  if (user) localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(user));
  else localStorage.removeItem(LOCAL_STORAGE_KEY);
  // localStorage's own "storage" event only fires in OTHER tabs, so tell
  // components that already read it (like NavBar) about a change in this one.
  window.dispatchEvent(new Event("survivor-fantasy-user-changed"));
}

// Goes to Google and doesn't come back here: the trip ends on /login.
// Returns an error message if it couldn't start.
export async function goToGoogle(options: { link?: string; join?: string } = {}): Promise<string> {
  try {
    const res = await fetch("/api/auth/google", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(options),
    });
    const data = await res.json();
    if (res.ok) {
      window.location.href = data.url;
      return "";
    }
    return data.error;
  } catch {
    return "Couldn't reach the server. Try again.";
  }
}

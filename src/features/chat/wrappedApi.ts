import { useEffect, useState } from "react";

const apiUrl = import.meta.env.VITE_CHAT_URL;

export interface WrappedStat {
  value: string;
  label: string;
}

export interface WrappedCard {
  title: string;
  /** markdown */
  body: string;
  printable: boolean;
}

export interface WrappedMatch {
  name: string;
  /** markdown */
  body: string;
}

export interface Wrapped {
  year: number;
  content: {
    title: string;
    intro: string | null;
    stats: WrappedStat[];
    cards: WrappedCard[];
    match: WrappedMatch | null;
  };
}

/** the caller's latest year-in-review, or null for the (default) user who has none. */
export async function getWrapped(): Promise<Wrapped | null> {
  const response = await fetch(`${apiUrl}/v1/chat/wrapped`, { credentials: "include" });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.json();
}

export function useWrapped(): Wrapped | null {
  const [wrapped, setWrapped] = useState<Wrapped | null>(null);
  useEffect(() => {
    let cancelled = false;
    getWrapped()
      .then((w) => {
        if (!cancelled) setWrapped(w);
      })
      // a novelty section must never surface as an error on the chat page
      .catch((err) => console.error("Failed to load wrapped:", err));
    return () => {
      cancelled = true;
    };
  }, []);
  return wrapped;
}

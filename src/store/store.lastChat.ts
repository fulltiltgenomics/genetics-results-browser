import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

interface LastChatState {
  sessionId: string | null;
  setSessionId: (sessionId: string | null) => void;
}

/** the saved conversation this tab had open last, for the Chat link on the other pages. null after
 *  a blank or a secret chat: neither can be reopened. sessionStorage, so that two tabs do not
 *  send each other to the wrong conversation */
export const useLastChatStore = create<LastChatState>()(
  persist(
    (set) => ({
      sessionId: null,
      setSessionId: (sessionId) => set({ sessionId }),
    }),
    { name: "last-chat", storage: createJSONStorage(() => sessionStorage) }
  )
);

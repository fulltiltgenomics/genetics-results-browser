import type { PendingAttachment } from "./chat.types";

/** unsent text and attachments per conversation, keyed by session id; every chat that is not saved
 *  yet shares "new". at module level so that they outlive ChatPage, which unmounts when the user
 *  goes to another page. in memory only: an attachment is a File, so a reload drops them */
export const chatDrafts = new Map<string, { text: string; attachments: PendingAttachment[] }>();

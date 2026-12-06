export type NoteSessionBlock = { message: string; action: "sign-in" | "finish-deletion" };

export function noteSignInPrompt(state: {
  user: boolean;
  ready: boolean;
  loading: boolean;
  authError: string | null;
  pendingDeletion?: boolean;
  unverifiedSession?: boolean;
}): NoteSessionBlock | null {
  if (state.loading) return null;
  if (state.pendingDeletion) return { message: "Your account is being deleted.", action: "finish-deletion" };
  if (state.authError || (state.user && !state.ready) || (!state.user && state.unverifiedSession)) {
    return { message: "Your session couldn't be verified.", action: "sign-in" };
  }
  return null;
}

export class PendingNoteSync extends Error {}

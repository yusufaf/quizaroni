import { create } from 'zustand';
import { UUID } from 'shared/types';

type NoteEdit = { text: string; failed: boolean };

type NoteEditsStore = {
    /** The last edit of each note, until it is saved. */
    byNote: Record<UUID, NoteEdit>;
    /** Returns what to call when this edit's save ends. */
    start: (noteUUID: UUID, text: string) => (failed: boolean) => void;
    /** Forget a failed edit. One that is still saving may yet fail. */
    discardFailed: (noteUUID: UUID) => void;
};

const without = (byNote: Record<UUID, NoteEdit>, noteUUID: UUID) => {
    const { [noteUUID]: _, ...rest } = byNote;
    return rest;
};

// Keeps the text of an edit that couldn't be saved, which the cached set loses
// when the edit is undone. In memory only: a reload forgets it.
export const useNoteEdits = create<NoteEditsStore>()((set) => ({
    byNote: {},
    start: (noteUUID, text) => {
        const edit: NoteEdit = { text, failed: false };
        set(({ byNote }) => ({ byNote: { ...byNote, [noteUUID]: edit } }));
        return (failed) =>
            set((state) => {
                // A newer edit of the note has replaced this one.
                if (state.byNote[noteUUID] !== edit) return state;
                return {
                    byNote: failed
                        ? {
                              ...state.byNote,
                              [noteUUID]: { ...edit, failed: true },
                          }
                        : without(state.byNote, noteUUID),
                };
            });
    },
    discardFailed: (noteUUID) =>
        set((state) =>
            state.byNote[noteUUID]?.failed
                ? { byNote: without(state.byNote, noteUUID) }
                : state
        ),
}));

export const failedText = (edit?: NoteEdit) =>
    edit?.failed ? edit.text : undefined;

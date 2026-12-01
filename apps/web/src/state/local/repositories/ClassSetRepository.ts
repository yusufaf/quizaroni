import type { Studyset } from 'shared/types';
import { randomUUID } from 'shared/utilities/uuid';
import { type ClassSetOverlay, getDatabase } from '../db';

// Class sets cached for offline study. Only the class read writes here, and
// SyncEngine never reads this table, so a cached set is never pushed.
export class ClassSetRepository {
    async get(studysetUUID: string): Promise<Studyset | undefined> {
        const row = await getDatabase().classSets.get(studysetUUID);
        if (!row) return undefined;
        const { _cachedAt: _, ...set } = row;
        return set;
    }

    async put(set: Studyset): Promise<void> {
        await getDatabase().classSets.put({ ...set, _cachedAt: Date.now() });
    }

    async remove(studysetUUID: string): Promise<void> {
        await getDatabase().classSets.delete(studysetUUID);
    }
}

const emptyOverlay = (
    userUUID: string,
    studysetUUID: string
): ClassSetOverlay => ({
    userUUID,
    studysetUUID,
    favorited: false,
    labels: [],
    notes: {},
    updatedAt: 0,
});

// A student's own notes, labels and favorite on a class set. The teacher's
// set is never touched; this stays on the device.
export class ClassSetOverlayRepository {
    async get(
        userUUID: string,
        studysetUUID: string
    ): Promise<ClassSetOverlay> {
        return (
            (await getDatabase().classSetOverlays.get([
                userUUID,
                studysetUUID,
            ])) ?? emptyOverlay(userUUID, studysetUUID)
        );
    }

    async listForUser(userUUID: string): Promise<ClassSetOverlay[]> {
        return getDatabase()
            .classSetOverlays.where('userUUID')
            .equals(userUUID)
            .toArray();
    }

    private async update(
        userUUID: string,
        studysetUUID: string,
        change: (overlay: ClassSetOverlay) => ClassSetOverlay
    ): Promise<void> {
        const db = getDatabase();
        await db.transaction('rw', db.classSetOverlays, async () => {
            const current = await this.get(userUUID, studysetUUID);
            await db.classSetOverlays.put({
                ...change(current),
                updatedAt: Date.now(),
            });
        });
    }

    setFavorited(
        userUUID: string,
        studysetUUID: string,
        favorited: boolean
    ): Promise<void> {
        return this.update(userUUID, studysetUUID, (o) => ({
            ...o,
            favorited,
        }));
    }

    setLabels(
        userUUID: string,
        studysetUUID: string,
        labels: string[]
    ): Promise<void> {
        return this.update(userUUID, studysetUUID, (o) => ({
            ...o,
            labels: [...new Set(labels)],
        }));
    }

    async addNote(
        userUUID: string,
        studysetUUID: string,
        cardUUID: string
    ): Promise<string> {
        const noteUUID = randomUUID();
        await this.update(userUUID, studysetUUID, (o) => ({
            ...o,
            notes: {
                ...o.notes,
                [cardUUID]: [
                    ...(o.notes[cardUUID] ?? []),
                    { noteUUID, text: '' },
                ],
            },
        }));
        return noteUUID;
    }

    editNote(
        userUUID: string,
        studysetUUID: string,
        cardUUID: string,
        noteUUID: string,
        text: string
    ): Promise<void> {
        return this.update(userUUID, studysetUUID, (o) => ({
            ...o,
            notes: {
                ...o.notes,
                [cardUUID]: (o.notes[cardUUID] ?? []).map((note) =>
                    note.noteUUID === noteUUID ? { ...note, text } : note
                ),
            },
        }));
    }

    deleteNote(
        userUUID: string,
        studysetUUID: string,
        cardUUID: string,
        noteUUID: string
    ): Promise<void> {
        return this.update(userUUID, studysetUUID, (o) => ({
            ...o,
            notes: {
                ...o.notes,
                [cardUUID]: (o.notes[cardUUID] ?? []).filter(
                    (note) => note.noteUUID !== noteUUID
                ),
            },
        }));
    }
}

export const classSetRepository = new ClassSetRepository();
export const classSetOverlayRepository = new ClassSetOverlayRepository();

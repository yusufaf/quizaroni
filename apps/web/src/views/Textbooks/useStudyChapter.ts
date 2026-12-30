import { useEffect, useRef, useState } from 'react';
import type { Textbook, TextbookChapter } from '@quizaroni/shared-types';
import { useNavigate } from 'react-router-dom';
import { STUDY_MODES } from 'shared/constants';
import { accountLimitMessage } from 'shared/utilities/accountLimit';
import { studyPath } from 'shared/utilities/studyCardFilter';
import { randomUUID } from 'shared/utilities/uuid';
import {
    type NewStudyset,
    useCreateStudyset,
    useGetAllStudysets,
} from 'state/api/studysetsAPI';
import { cardProgressRepository } from 'state/local/repositories';
import { loadCardProgress } from 'state/local/sync/cardProgressSync';
import { chapterOf, chapterProgress } from './courseProgress';
import { chapterDecks } from './textbookSets';

/** Opens a chapter in Review Due, making its set first if there's none. */
export const useStudyChapter = (
    book: Textbook,
    chapter: TextbookChapter,
    /** The set already known to be for this chapter. */
    knownUUID: string | undefined
) => {
    const navigate = useNavigate();
    // Only refetched on Study: a visitor without an account has no library.
    const library = useGetAllStudysets({ enabled: false });
    const { mutateAsync: createStudyset } = useCreateStudyset('textbook');
    const [isStarting, setIsStarting] = useState(false);
    const [error, setError] = useState<
        | 'textbooks.startOffline'
        | 'textbooks.startFailed'
        | 'errors.storageFull'
        | 'errors.tooManySets'
    >();

    const busyRef = useRef(false);
    const mountedRef = useRef(false);
    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);
    // Kept for another try, so a create whose answer got lost isn't repeated.
    const newSetRef = useRef<NewStudyset>();

    const findOrCreate = async (): Promise<string> => {
        // The list here may be old, and the set made on another device.
        const { data, isSuccess } = await library.refetch();
        if (!isSuccess) throw new Error('Could not load the library');
        const sets = (data?.studysets ?? []).filter(
            (set) => chapterOf(set, book) === chapter.number
        );
        if (sets.length > 0) {
            if (sets.length > 1) await loadCardProgress();
            const stats = await cardProgressRepository.getStudyStats(sets);
            const existing = chapterProgress(book, sets, stats).find(
                (entry) => entry.chapter.number === chapter.number
            )?.set;
            if (existing) return existing.studysetUUID;
        }

        if (!newSetRef.current) {
            const [deck] = chapterDecks(book, [chapter]);
            if (!deck) throw new Error('The chapter has no cards');
            newSetRef.current = {
                studysetUUID: randomUUID(),
                title: deck.title,
                cards: deck.cards,
                categories: [],
                ...deck.details,
            };
        }
        const newSet = newSetRef.current;
        const response = await createStudyset(newSet);
        if (response.studyset?.studysetUUID !== newSet.studysetUUID) {
            throw new Error('The server created a different set');
        }
        return newSet.studysetUUID;
    };

    const study = async () => {
        if (busyRef.current) return;
        const open = (studysetUUID: string) =>
            void navigate(studyPath(studysetUUID, STUDY_MODES.REVIEW));
        setError(undefined);
        if (knownUUID) {
            open(knownUUID);
            return;
        }
        if (!navigator.onLine) {
            setError('textbooks.startOffline');
            return;
        }
        busyRef.current = true;
        setIsStarting(true);
        try {
            const studysetUUID = await findOrCreate();
            if (mountedRef.current) open(studysetUUID);
        } catch (err) {
            console.error('Could not start the chapter', err);
            setError(accountLimitMessage(err) ?? 'textbooks.startFailed');
        } finally {
            busyRef.current = false;
            setIsStarting(false);
        }
    };

    return { study: () => void study(), isStarting, error };
};

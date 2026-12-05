import { useEffect, useRef } from 'react';
import { useStudySessionStore } from 'state/stores/studySession';
import type { Card, StudySessionState } from 'shared/types';

// A session resumed from an earlier visit (#158) still holds the cards it
// started with. Once this visit's cards are known, bring it in line (#244):
// fresh content in place, or no session so the view starts a new one.
// Runs once per mount; the ref also absorbs StrictMode's second effect run.
export const useResumeCheck = (
    session: StudySessionState | null,
    setCards: Card[],
    sessionCards: Card[] | undefined
) => {
    const resumeSession = useStudySessionStore((s) => s.resumeSession);
    const checked = useRef(false);
    useEffect(() => {
        if (checked.current || !sessionCards) return;
        checked.current = true;
        if (session) resumeSession(setCards, sessionCards);
    }, [sessionCards]);
};

import { useLayoutEffect, useRef } from 'react';
import { useStudySessionStore } from 'state/stores/studySession';
import type { Card, StudySessionState } from 'shared/types';

// A session resumed from an earlier visit (#158) still holds the cards it
// started with. Once this visit's cards are known, bring it in line (#244):
// fresh content in place, or no session so the view starts a new one.
// `finished` drops a session with nothing left to do in it.
// A session with no answer yet hasn't really started, and may be the one that
// waited behind the last results: time away from it mustn't count.
// Runs once per mount; the ref also absorbs StrictMode's second effect run.
// Layout effect: study routes render in a transition (React Router 7's
// RouterProvider), so a passive effect would paint the stale snapshot first.
export const useResumeCheck = (
    session: StudySessionState | null,
    setCards: Card[],
    sessionCards: Card[] | undefined,
    finished = false
) => {
    const resumeSession = useStudySessionStore((s) => s.resumeSession);
    const checked = useRef(false);
    useLayoutEffect(() => {
        if (checked.current || !sessionCards) return;
        checked.current = true;
        if (!session) return;
        if (finished) {
            useStudySessionStore.setState({ activeSession: null });
            return;
        }
        resumeSession(setCards, sessionCards);
        const { activeSession: current } = useStudySessionStore.getState();
        if (!current || current.answers.length > 0) return;
        useStudySessionStore.setState({
            activeSession: { ...current, startTime: new Date().toISOString() },
        });
    }, [sessionCards]);
};

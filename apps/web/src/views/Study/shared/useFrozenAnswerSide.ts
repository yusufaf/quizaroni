import { useState } from 'react';
import type { Card, CardSide, StudySessionState } from 'shared/types';
import { answerSideFor } from 'shared/utilities/studySettings';

/**
 * The side the student answers the current card with (#426), fixed for as
 * long as that card is shown: changing "Answer with" applies from the next
 * card, so an answered card's options and feedback stay as they were. Only
 * the side is kept, never the text, so a resumed session still shows edits
 * (#244). `cardKey` changes with the session, the position and the card.
 */
export const useFrozenAnswerSide = (
    session: StudySessionState | null,
    currentCard: Card | undefined
): { cardKey: string; side: CardSide } => {
    const [frozen, setFrozen] = useState<{
        key: string;
        side: CardSide;
    } | null>(null);

    if (!session || !currentCard) return { cardKey: '', side: 'definition' };

    const cardKey = `${session.sessionId}:${session.currentCardIndex}:${currentCard.cardUUID}`;
    if (frozen?.key === cardKey) return { cardKey, side: frozen.side };

    const side = answerSideFor(
        currentCard,
        session.settings.answerWith,
        session.sessionId ?? ''
    );
    // Adjusting state during render: React re-renders before painting, so
    // the new card never shows with the previous card's side.
    setFrozen({ key: cardKey, side });
    return { cardKey, side };
};

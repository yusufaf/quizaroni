import { useEffect } from 'react';
import type { Card, CardSide } from 'shared/types';
import { clipsOn } from 'shared/utilities/cardFiles';
import { playSounds, preloadClips, stopCardAudio } from './cardAudio';
import { soundsFor } from './soundsFor';

/**
 * Plays the prompt's own clips when a card appears while Audio is on, and
 * stops every sound when the card goes away. The prompt is never read aloud.
 */
export function usePromptAudio({
    card,
    cardKey,
    side,
    enabled,
}: {
    card: Card | undefined;
    /** Changes when another card, or the same card again, is asked. */
    cardKey: string;
    side: CardSide;
    enabled: boolean;
}): void {
    // Not on `card`: a sync can replace it with an equal one mid-question.
    useEffect(() => {
        if (!card) return;
        const clips = clipsOn(card.files, side);
        preloadClips(clips);
        if (enabled && clips.length > 0) {
            playSounds(
                soundsFor({ clips, text: card[side], readAloud: false })
            );
        }
        return stopCardAudio;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [cardKey, side, enabled, !card]);
}

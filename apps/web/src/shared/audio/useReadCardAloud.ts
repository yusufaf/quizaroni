import type { SetLanguages } from '@quizaroni/shared-types';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import type { Card, GetUserResponse } from 'shared/types';
import { clipsOn } from 'shared/utilities/cardFiles';
import { playSounds } from './cardAudio';
import { soundsFor } from './soundsFor';

/** Plays the card's term, then its definition. */
export function useReadCardAloud(
    card: Card,
    { termLanguage, definitionLanguage }: SetLanguages
): () => void {
    // Read on click: subscribing here would re-render every card of a set when
    // the user loads.
    const queryClient = useQueryClient();
    const stop = useRef<() => void>();
    useEffect(() => () => stop.current?.(), []);

    return () => {
        stop.current = playSounds(
            (['term', 'definition'] as const).flatMap((side) =>
                soundsFor({
                    clips: clipsOn(card.files, side),
                    text: card[side],
                    readAloud: true,
                    lang: side === 'term' ? termLanguage : definitionLanguage,
                })
            ),
            queryClient.getQueryData<GetUserResponse>(['user'])?.user?.metadata
                ?.ttsVoice
        );
    };
}

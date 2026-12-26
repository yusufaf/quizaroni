import { useEffect, useRef } from 'react';
import { DEFAULT_USER_RESPONSE } from 'shared/constants';
import type { Card } from 'shared/types';
import { clipsOn } from 'shared/utilities/cardFiles';
import { useGetUser } from 'state/api/usersAPI';
import { playSounds } from './cardAudio';
import { soundsFor } from './soundsFor';

/** Plays the card's term, then its definition. */
export function useReadCardAloud(card: Card): () => void {
    const { data: userData = DEFAULT_USER_RESPONSE } = useGetUser();
    const stop = useRef<() => void>();
    useEffect(() => () => stop.current?.(), []);

    return () => {
        stop.current = playSounds(
            (['term', 'definition'] as const).flatMap((side) =>
                soundsFor({
                    clips: clipsOn(card.files, side),
                    text: card[side],
                    readAloud: true,
                })
            ),
            userData.user?.metadata?.ttsVoice
        );
    };
}

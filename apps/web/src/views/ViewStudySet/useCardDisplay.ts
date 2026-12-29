import type { SetLanguages } from '@quizaroni/shared-types';
import { useMemo } from 'react';
import {
    DEFAULT_TERMINOLOGY,
    FORMAT_TERMINOLOGIES,
    LABEL_TERMINOLOGIES,
} from 'shared/constants';
import type { Studyset } from 'shared/types';

/** The set's display settings that a card needs. */
export type CardDisplay = SetLanguages & {
    termLabel?: string;
    definitionLabel?: string;
    cardLabel: string;
    contentOnly: boolean;
    indexVisible: boolean;
    backgroundColorVisible: boolean;
    textColorVisible: boolean;
};

/**
 * Keeps the same object until one of these settings changes. Any other
 * setting, such as the layout, also makes a new `metadata`, and that must not
 * re-render every card.
 */
export const useCardDisplay = (
    metadata: Studyset['metadata'] | undefined
): CardDisplay => {
    const {
        terminology,
        customTerminology,
        labelTerminology,
        customLabelTerminology,
        contentOnly,
        cardIndexVisible,
        backgroundColorVisible,
        textColorVisible,
        termLanguage,
        definitionLanguage,
    } = metadata ?? ({} as Partial<Studyset['metadata']>);

    return useMemo(() => {
        const [termLabel, definitionLabel] =
            terminology === FORMAT_TERMINOLOGIES.CUSTOM
                ? (customTerminology?.split('/') ?? [])
                : (terminology ?? DEFAULT_TERMINOLOGY).split('/');
        return {
            termLabel,
            definitionLabel,
            cardLabel:
                labelTerminology === LABEL_TERMINOLOGIES.CUSTOM
                    ? (customLabelTerminology ?? '')
                    : (labelTerminology ?? LABEL_TERMINOLOGIES.CARD),
            contentOnly: !!contentOnly,
            indexVisible: cardIndexVisible !== false,
            backgroundColorVisible: !!backgroundColorVisible,
            textColorVisible: !!textColorVisible,
            termLanguage,
            definitionLanguage,
        };
    }, [
        terminology,
        customTerminology,
        labelTerminology,
        customLabelTerminology,
        contentOnly,
        cardIndexVisible,
        backgroundColorVisible,
        textColorVisible,
        termLanguage,
        definitionLanguage,
    ]);
};

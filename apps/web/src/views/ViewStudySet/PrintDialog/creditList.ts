import { type ImageCredit, readImageCredit } from '@quizaroni/shared-types';
import type { Card } from 'shared/types';

export type PrintedCredit = {
    /** The card's position in the printout, from 1. */
    cardNumber: number;
    credit: ImageCredit;
    fileURL: string;
};

/** Credits of the cards' images, in the order the images are printed. */
export function creditsOf(cards: Card[]): PrintedCredit[] {
    return cards.flatMap((card, index) =>
        (['term', 'definition'] as const).flatMap((side) =>
            card.files.flatMap((file) => {
                const credit = readImageCredit(file.credit);
                return file.association === side && file.signedURL && credit
                    ? [
                          {
                              cardNumber: index + 1,
                              credit,
                              fileURL: file.signedURL,
                          },
                      ]
                    : [];
            })
        )
    );
}

export const creditText = ({
    title,
    author,
    license,
    restrictions,
}: ImageCredit) =>
    [title, author, license, restrictions].filter(Boolean).join(' · ');

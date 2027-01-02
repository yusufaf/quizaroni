import { publisherOf, type ExploreSetSummary } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import {
    TileDescription,
    TilePreviewItem,
    TilePreviewList,
    TilePreviewTerm,
} from './ExploreStyles';

type Props = {
    item: ExploreSetSummary;
    /** How many terms to show; all that came with the set by default. */
    max?: number;
    lines?: number;
};

/** A public set's first terms, or its description, and the book it's from. */
const SetCardPreviews = ({ item, max = Infinity, lines = 2 }: Props) => {
    const { t } = useTranslation(['explore', 'common']);
    const { description, termCount, credits = [] } = item;
    const previews = item.previews.slice(0, max);

    return (
        <>
            {/* role="list": WebKit drops list semantics, and with them the
                label, from a ul with list-style: none. */}
            {previews.length > 0 ? (
                <TilePreviewList
                    role="list"
                    aria-label={t('tile.previews', {
                        shown: previews.length,
                        count: termCount,
                    })}
                >
                    {previews.map(({ term, definition }, i) => (
                        <TilePreviewItem key={i} lines={lines}>
                            <TilePreviewTerm>{term}</TilePreviewTerm>
                            {definition && ` — ${definition}`}
                        </TilePreviewItem>
                    ))}
                </TilePreviewList>
            ) : (
                max > 0 &&
                description && <TileDescription>{description}</TileDescription>
            )}
            {/* Text only: the title's link covers the whole card. */}
            {credits[0] && (
                <TileDescription>
                    {credits.length === 1
                        ? t('common:setCredit.short', {
                              title: credits[0].title,
                              publisher: publisherOf(credits[0]),
                          })
                        : t('common:setCredit.books', {
                              number: credits.length,
                          })}
                </TileDescription>
            )}
        </>
    );
};

export default SetCardPreviews;

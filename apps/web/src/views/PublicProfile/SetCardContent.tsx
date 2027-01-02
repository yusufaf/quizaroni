import type { ExploreSetSummary } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import SavePublicSetButton from 'shared/components/SavePublicSetButton/SavePublicSetButton';
import { formatRelativeDate, toSubjectId } from 'views/Explore/communityFeed';
import {
    TileEyebrow,
    TileFooter,
    TileLink,
    TileMeta,
    TileTitle,
} from 'views/Explore/ExploreStyles';
import SetCardPreviews from 'views/Explore/SetCardPreviews';

type Props = {
    item: ExploreSetSummary;
    /** How many terms to show. */
    previews: number;
    previewLines?: number;
    /** False on the reader's own profile. */
    canSave: boolean;
};

/**
 * A set on its author's profile. Like Explore's card, without the author and
 * the report flag: the page names the one and a set is reported from its own
 * page. Its parent has to be positioned, because the title's link covers it.
 */
const SetCardContent = ({
    item,
    previews,
    previewLines = 2,
    canSave,
}: Props) => {
    const { t, i18n } = useTranslation(['explore', 'common']);
    const { studysetUUID, title, subject, termCount, publishedAt } = item;
    const displayTitle = title.trim() || t('tile.untitled');

    return (
        <>
            <TileEyebrow>
                {t(`common:subjects.${toSubjectId(subject)}`)}
            </TileEyebrow>
            <TileTitle lines={4}>
                <TileLink to={`/view/${studysetUUID}`}>{displayTitle}</TileLink>
            </TileTitle>
            <SetCardPreviews item={item} max={previews} lines={previewLines} />
            <TileFooter sx={{ minHeight: '2rem', pt: previews > 0 ? 0.5 : 0 }}>
                <TileMeta>
                    {t('community.termCount', { count: termCount })}
                    {' · '}
                    <time dateTime={publishedAt}>
                        {formatRelativeDate(
                            publishedAt,
                            new Date(),
                            i18n?.language ?? 'en'
                        )}
                    </time>
                </TileMeta>
                {canSave && (
                    <SavePublicSetButton
                        studysetUUID={studysetUUID}
                        title={displayTitle}
                        variant="icon"
                    />
                )}
            </TileFooter>
        </>
    );
};

export default SetCardContent;

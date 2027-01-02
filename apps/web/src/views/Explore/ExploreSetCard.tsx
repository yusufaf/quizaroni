import type { ExploreSetSummary } from '@quizaroni/shared-types';
import { useTranslation } from 'react-i18next';
import AuthorLink from 'shared/components/AuthorLink/AuthorLink';
import PublicAvatar from 'shared/components/PublicAvatar/PublicAvatar';
import ReportSetButton from 'shared/components/ReportSetButton/ReportSetButton';
import SavePublicSetButton from 'shared/components/SavePublicSetButton/SavePublicSetButton';
import { formatRelativeDate, toSubjectId } from './communityFeed';
import {
    CardByline,
    TileArticle,
    TileEyebrow,
    TileFooter,
    TileFooterEnd,
    TileLink,
    TileMeta,
    TileTitle,
} from './ExploreStyles';
import SetCardPreviews from './SetCardPreviews';

type Props = { item: ExploreSetSummary };

// No animation delay: a stagger across a growing feed would hold back the
// last cards of a 48-item page by seconds.
const ExploreSetCard = ({ item }: Props) => {
    const { t, i18n } = useTranslation(['explore', 'common']);
    const {
        studysetUUID,
        title,
        subject,
        termCount,
        username,
        authorProfile,
        publishedAt,
    } = item;
    const locale = i18n?.language ?? 'en';
    const displayTitle = title.trim() || t('tile.untitled');

    const avatar = (
        <PublicAvatar
            username={username}
            hasAvatar={authorProfile?.hasAvatar}
            sx={{ width: 24, height: 24, fontSize: '0.75rem' }}
        />
    );

    return (
        <TileArticle interactive>
            <TileEyebrow>
                {t(`common:subjects.${toSubjectId(subject)}`)}
            </TileEyebrow>
            <TileTitle lines={2}>
                <TileLink to={`/view/${studysetUUID}`}>{displayTitle}</TileLink>
            </TileTitle>
            <SetCardPreviews item={item} />
            <TileFooter>
                <CardByline>
                    {authorProfile ? (
                        // Above the title's link, which covers the card.
                        <AuthorLink
                            username={authorProfile.username}
                            sx={{ position: 'relative', zIndex: 1, gap: 1 }}
                        >
                            {avatar}@{authorProfile.username}
                        </AuthorLink>
                    ) : (
                        <>
                            {avatar}
                            <span>
                                {username
                                    ? `@${username}`
                                    : t('community.anonymous')}
                            </span>
                        </>
                    )}
                </CardByline>
                <TileFooterEnd>
                    <TileMeta>
                        {t('community.termCount', { count: termCount })}
                        {' · '}
                        <time dateTime={publishedAt}>
                            {formatRelativeDate(
                                publishedAt,
                                new Date(),
                                locale
                            )}
                        </time>
                    </TileMeta>
                    <SavePublicSetButton
                        studysetUUID={studysetUUID}
                        title={displayTitle}
                        variant="icon"
                    />
                    <ReportSetButton
                        studysetUUID={studysetUUID}
                        title={displayTitle}
                        variant="icon"
                    />
                </TileFooterEnd>
            </TileFooter>
        </TileArticle>
    );
};

export default ExploreSetCard;

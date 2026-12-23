import { Link, Typography } from '@mui/material';
import { readImageCredit } from '@quizaroni/shared-types';
import { NewTabHint } from 'components/DocsLink/DocsLink';
import { useTranslation } from 'react-i18next';
import type { CardFileMetadata } from 'shared/types';

type Props = {
    file: Pick<CardFileMetadata, 'credit'>;
};

/** Licence and author under a small image. No links: the card is clickable. */
export const CreditLine = ({
    file,
    color = 'inherit',
}: Props & { color?: string }) => {
    // Read again here: an imported file is shown before anything checks it.
    const credit = readImageCredit(file.credit);
    if (!credit) return null;
    return (
        <Typography
            variant="caption"
            sx={{
                width: '10rem',
                marginTop: '0.25rem',
                color,
                lineHeight: 1.3,
                overflowWrap: 'anywhere',
                display: '-webkit-box',
                WebkitBoxOrient: 'vertical',
                WebkitLineClamp: 2,
                overflow: 'hidden',
            }}
        >
            {[credit.license, credit.author].filter(Boolean).join(' · ')}
        </Typography>
    );
};

const CreditLink = ({ href, children }: { href: string; children: string }) => (
    <Link
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        color="inherit"
        underline="always"
    >
        {children}
        <NewTabHint />
    </Link>
);

/** The full credit, for the dark background of an enlarged image. */
export const CreditDetails = ({
    file,
    hideTitle = false,
    hideSource = false,
}: Props & { hideTitle?: boolean; hideSource?: boolean }) => {
    const { t } = useTranslation();
    const credit = readImageCredit(file.credit);
    if (!credit) return null;
    return (
        <Typography
            component="div"
            variant="body2"
            sx={{
                maxWidth: '100%',
                color: 'white',
                textAlign: 'center',
                overflowWrap: 'anywhere',
            }}
        >
            {!hideTitle && <div>{credit.title}</div>}
            {credit.author && (
                <div>{t('imageCredit.author', { author: credit.author })}</div>
            )}
            <div>
                {credit.licenseUrl ? (
                    <CreditLink href={credit.licenseUrl}>
                        {credit.license}
                    </CreditLink>
                ) : (
                    credit.license
                )}
                {!hideSource && (
                    <>
                        {' · '}
                        <CreditLink href={credit.sourceUrl}>
                            {t('imageCredit.source')}
                        </CreditLink>
                    </>
                )}
            </div>
            {credit.restrictions && (
                <div>
                    {t('imageCredit.restrictions', {
                        restrictions: credit.restrictions,
                    })}
                </div>
            )}
            <div>{t('imageCredit.resized')}</div>
        </Typography>
    );
};

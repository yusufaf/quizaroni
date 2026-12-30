import { useId, useState } from 'react';
import { Box, Button, Link, Typography } from '@mui/material';
import type { SxProps, Theme } from '@mui/material/styles';
import { publisherOf, type TextbookCredit } from '@quizaroni/shared-types';
import { NewTabHint } from 'components/DocsLink/DocsLink';
import { useTranslation } from 'react-i18next';
import {
    creditedTo,
    FREE_ACCESS_WORDING,
} from 'shared/utilities/textbookSources';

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

const Credit = ({
    credit,
    compact,
}: {
    credit: TextbookCredit;
    compact: boolean;
}) => {
    const { t } = useTranslation();
    const { title, license, licenseUrl, url } = credit;
    const isOpenStax = credit.provider === 'openstax';
    const from = () =>
        isOpenStax
            ? t('setCredit.from', { title })
            : t('setCredit.fromWords', { title, author: creditedTo(credit) });
    return (
        <>
            {compact
                ? t('setCredit.short', {
                      title,
                      publisher: publisherOf(credit),
                  })
                : from()}{' '}
            <CreditLink href={licenseUrl}>{license}</CreditLink>
            {'. '}
            {isOpenStax ? (
                <span lang="en">{FREE_ACCESS_WORDING}</span>
            ) : (
                t('setCredit.source')
            )}{' '}
            <CreditLink href={url}>{url.replace('https://', '')}</CreditLink>
        </>
    );
};

type Props = {
    credits?: TextbookCredit[];
    /** One line per book, for study pages. */
    compact?: boolean;
    sx?: SxProps<Theme>;
};

/** The open textbooks a set's cards came from. Nothing for any other set. */
const SetCredit = ({ credits = [], compact = false, sx }: Props) => {
    const { t } = useTranslation();
    const listId = useId();
    const [expanded, setExpanded] = useState(false);
    if (credits.length === 0) return null;

    const collapsible = credits.length > (compact ? 1 : 2);
    return (
        // Positioned, so the links' hidden text can't stretch a dialog's own
        // scroll area.
        <Box sx={[{ position: 'relative' }, ...(Array.isArray(sx) ? sx : [sx])]}>
            {collapsible && (
                <Button
                    size="small"
                    color="inherit"
                    // A set's page clips an outline drawn outside the button.
                    sx={{ '&.Mui-focusVisible': { outlineOffset: '-3px' } }}
                    aria-expanded={expanded}
                    aria-controls={expanded ? listId : undefined}
                    onClick={() => setExpanded(!expanded)}
                >
                    {t('setCredit.sources', { number: credits.length })}
                </Button>
            )}
            {(!collapsible || expanded) && (
                <div id={listId}>
                    {credits.map((credit) => (
                        <Typography
                            key={credit.url}
                            variant={compact ? 'caption' : 'body2'}
                            component="p"
                            color="text.secondary"
                            sx={{
                                overflowWrap: 'anywhere',
                                '& + &': { mt: 0.5 },
                            }}
                        >
                            <Credit credit={credit} compact={compact} />
                        </Typography>
                    ))}
                </div>
            )}
        </Box>
    );
};

export default SetCredit;

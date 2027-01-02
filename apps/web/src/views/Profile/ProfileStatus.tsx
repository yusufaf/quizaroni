import { type ReactNode, type RefObject, useRef } from 'react';
import { Link as LinkIcon, VisibilityOutlined } from '@mui/icons-material';
import { Box, Button, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router-dom';
import { useCopyText } from 'shared/hooks/useCopyText';
import { useDisplayFont } from 'shared/hooks/useDisplayFont';
import { profilePath } from 'shared/utilities/profilePaths';
import { fontScale } from 'views/ViewStudySet/layout';

type HeadingProps = {
    title: string;
    headingRef: RefObject<HTMLHeadingElement>;
    children: ReactNode;
};

/** Whether the profile is on, in one line. Gets focus when that changes. */
export const StatusHeading = ({
    title,
    headingRef,
    children,
}: HeadingProps) => {
    const displayFont = useDisplayFont();
    return (
        <Box
            sx={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 0.5,
                minWidth: 0,
            }}
        >
            <Typography
                component="h2"
                ref={headingRef}
                tabIndex={-1}
                sx={(theme) => ({
                    ...displayFont,
                    lineHeight: 1.15,
                    fontSize: {
                        xs: `${1.625 * fontScale(theme)}rem`,
                        md: `${1.875 * fontScale(theme)}rem`,
                    },
                    '&:focus': { outline: 'none' },
                })}
            >
                {title}
            </Typography>
            {children}
        </Box>
    );
};

type Props = {
    username: string;
    headingRef: RefObject<HTMLHeadingElement>;
    isTurningOff: boolean;
    onTurnOff: () => void;
};

export const ProfileIsOn = ({
    username,
    headingRef,
    isTurningOff,
    onTurnOff,
}: Props) => {
    const { t } = useTranslation('publicProfile');
    const addressRef = useRef<HTMLElement>(null);
    const copyText = useCopyText({
        copied: t('page.linkCopied'),
        copyManually: t('settings.copyManually'),
    });
    const path = profilePath(username);

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            <Box
                sx={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.75rem 1.5rem',
                }}
            >
                <StatusHeading
                    title={t('settings.onTitle')}
                    headingRef={headingRef}
                >
                    <Typography
                        component="span"
                        ref={addressRef}
                        sx={{ overflowWrap: 'anywhere' }}
                    >
                        {`${window.location.host}${path}`}
                    </Typography>
                </StatusHeading>
                <Box
                    sx={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 1,
                        width: { xs: '100%', sm: 'auto' },
                        '& .MuiButton-root': {
                            minHeight: '2.75rem',
                            flex: { xs: '1 1 auto', sm: 'none' },
                        },
                    }}
                >
                    <Button
                        component={RouterLink}
                        to={path}
                        variant="outlined"
                        color="inherit"
                        startIcon={<VisibilityOutlined />}
                    >
                        {t('settings.view')}
                    </Button>
                    <Button
                        variant="outlined"
                        color="inherit"
                        startIcon={<LinkIcon />}
                        onClick={() =>
                            void copyText(
                                `${window.location.origin}${path}`,
                                addressRef.current
                            )
                        }
                    >
                        {t('settings.copyLink')}
                    </Button>
                    <Button
                        variant="outlined"
                        color="inherit"
                        aria-label={t('settings.turnOffLabel')}
                        aria-describedby="public-profile-turn-off-note"
                        aria-disabled={isTurningOff}
                        onClick={onTurnOff}
                    >
                        {t('settings.turnOff')}
                    </Button>
                </Box>
            </Box>
            <Typography
                id="public-profile-turn-off-note"
                color="text.secondary"
            >
                {t('settings.turnOffNote')}
            </Typography>
        </Box>
    );
};

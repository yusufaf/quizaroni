import { useId } from 'react';
import { VisibilityOutlined } from '@mui/icons-material';
import { Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useClasses } from 'state/api/classesAPI';

type Props = {
    isOn: boolean;
    publicSets: number;
    otherSets: number;
};

/** What a public profile shows, to whom, and what it never shows. */
const ProfileAudience = ({ isOn, publicSets, otherSets }: Props) => {
    const { t } = useTranslation('publicProfile');
    const headingId = useId();
    const { data: classes = [] } = useClasses();
    const teaches = classes.some(({ role }) => role !== 'student');
    const neverShown = t('settings.never', { count: otherSets });

    return (
        <Box
            component="section"
            aria-labelledby={headingId}
            sx={{
                boxSizing: 'border-box',
                flex: { lg: '0 0 20rem' },
                position: { lg: 'sticky' },
                top: { lg: '1rem' },
                display: 'flex',
                flexDirection: 'column',
                gap: 1.5,
                p: { xs: 2, lg: '1.25rem 1.375rem' },
                border: 1,
                borderColor: 'divider',
                borderRadius: '0.875rem',
                backgroundColor: {
                    xs: 'background.paper',
                    md: 'background.default',
                },
            }}
        >
            <Typography
                component="h3"
                id={headingId}
                sx={{
                    fontSize: '1.1875rem',
                    fontWeight: 700,
                    lineHeight: 1.25,
                }}
            >
                {t(isOn ? 'settings.seeTitleOn' : 'settings.seeTitleOff')}
            </Typography>
            <Box
                component="ul"
                role="list"
                sx={{
                    listStyle: 'none',
                    m: 0,
                    p: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 1,
                }}
            >
                {[
                    t('settings.seeName'),
                    t('settings.seeAbout'),
                    t('settings.seeSets', { count: publicSets }),
                ].map((text) => (
                    <Box
                        component="li"
                        key={text}
                        sx={{ display: 'flex', gap: 1.25 }}
                    >
                        <VisibilityOutlined
                            aria-hidden="true"
                            sx={{ fontSize: '1.25rem', mt: '0.125rem' }}
                        />
                        <span>{text}</span>
                    </Box>
                ))}
            </Box>
            <Typography>
                <strong>{t('settings.neverLabel')}</strong> {neverShown}
            </Typography>
            {classes.length > 0 && (
                <Typography>
                    {t(
                        teaches
                            ? 'settings.classTeacher'
                            : 'settings.classStudent'
                    )}
                </Typography>
            )}
        </Box>
    );
};

export default ProfileAudience;

import { Box } from '@mui/material';
import { dateLocale } from 'i18n/languages';
import { QRCodeSVG } from 'qrcode.react';
import { useTranslation } from 'react-i18next';
import type { ClassDetail } from 'state/api/classesAPI';
import { joinCodeInfo } from './joinCode';
import PrintOnly from './PrintOnly';

type Props = { cls: ClassDetail };

// One page that fits A4 and Letter. Always black on white, whatever the theme.
const JoinPoster = ({ cls }: Props) => {
    const { t, i18n } = useTranslation();
    const { shown, joinUrl, address, expiresAt } = joinCodeInfo(cls);
    return (
        <PrintOnly pageMarginMm={12}>
            <Box
                sx={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '5mm',
                    textAlign: 'center',
                    color: '#000',
                    backgroundColor: '#fff',
                    lineHeight: 1.2,
                    fontSize: '16pt',
                    breakInside: 'avoid',
                }}
            >
                <Box
                    dir="auto"
                    sx={{
                        fontSize: '30pt',
                        fontWeight: 700,
                        overflowWrap: 'anywhere',
                        display: '-webkit-box',
                        WebkitLineClamp: 4,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                    }}
                >
                    {t('classes.join.title', { name: cls.name })}
                </Box>
                <QRCodeSVG
                    value={joinUrl}
                    marginSize={4}
                    level="M"
                    bgColor="#FFFFFF"
                    fgColor="#000000"
                    title={t('classes.invite.qrAlt', { name: cls.name })}
                    style={{ width: '120mm', height: '120mm', flexShrink: 0 }}
                />
                <Box
                    dir="ltr"
                    sx={{
                        fontFamily: 'monospace',
                        fontSize: '40pt',
                        fontWeight: 700,
                        letterSpacing: '0.1em',
                    }}
                >
                    {shown}
                </Box>
                <Box>{t('classes.invite.large.goTo')}</Box>
                <Box
                    dir="ltr"
                    sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}
                >
                    {address}
                </Box>
                {expiresAt !== null && (
                    <Box>
                        {t('classes.invite.expiresOn', {
                            date: expiresAt.toLocaleString(
                                dateLocale(i18n.resolvedLanguage),
                                { dateStyle: 'long', timeStyle: 'short' }
                            ),
                        })}
                    </Box>
                )}
                <Box sx={{ fontSize: '12pt' }}>
                    {t('classes.invite.large.posterHelp')}
                </Box>
            </Box>
        </PrintOnly>
    );
};

export default JoinPoster;

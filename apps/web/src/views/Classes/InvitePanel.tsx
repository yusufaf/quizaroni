import { useRef } from 'react';
import {
    Box,
    Button,
    Paper,
    Stack,
    TextField,
    Typography,
} from '@mui/material';
import { formatJoinCode } from '@quizaroni/shared-types';
import { QRCodeSVG } from 'qrcode.react';
import { useTranslation } from 'react-i18next';
import { useCopyText } from 'shared/hooks/useCopyText';

type Props = { name: string; code: string };

// For the class's teachers: the code, link and QR code that let students in.
const InvitePanel = ({ name, code }: Props) => {
    const { t } = useTranslation();
    const codeRef = useRef<HTMLParagraphElement>(null);
    const linkFieldRef = useRef<HTMLInputElement>(null);
    const copyCode = useCopyText({
        copied: t('classes.invite.codeCopied'),
        copyManually: t('classes.invite.copyCodeManually'),
    });
    const copyLink = useCopyText({
        copied: t('classes.invite.linkCopied'),
        copyManually: t('classes.invite.copyLinkManually'),
    });
    const shown = formatJoinCode(code);
    const joinUrl = new URL(`/join/${code}`, window.location.origin).href;

    return (
        <Paper
            variant="outlined"
            component="section"
            aria-labelledby="class-invite"
            sx={{ p: 3 }}
        >
            <Stack spacing={2}>
                <Typography variant="h5" component="h2" id="class-invite">
                    {t('classes.invite.title')}
                </Typography>
                <Stack
                    direction={{ xs: 'column', sm: 'row' }}
                    spacing={3}
                    alignItems={{ sm: 'center' }}
                >
                    <Stack spacing={2} sx={{ flex: 1, minWidth: 0 }}>
                        <Box>
                            <Typography variant="body2" color="text.secondary">
                                {t('classes.invite.codeLabel')}
                            </Typography>
                            <Typography
                                ref={codeRef}
                                component="p"
                                sx={{
                                    fontFamily: 'monospace',
                                    fontSize: '2.5rem',
                                    fontWeight: 700,
                                    letterSpacing: '0.1em',
                                }}
                            >
                                {shown}
                            </Typography>
                            <Button
                                variant="outlined"
                                onClick={() => copyCode(shown, codeRef.current)}
                                aria-label={t('classes.invite.copyCodeLabel')}
                            >
                                {t('classes.invite.copyCode')}
                            </Button>
                        </Box>
                        <Stack
                            direction={{ xs: 'column', sm: 'row' }}
                            spacing={1}
                        >
                            <TextField
                                inputRef={linkFieldRef}
                                label={t('classes.invite.linkLabel')}
                                value={joinUrl}
                                size="small"
                                fullWidth
                                InputProps={{ readOnly: true }}
                            />
                            <Button
                                variant="outlined"
                                sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}
                                onClick={() =>
                                    copyLink(joinUrl, linkFieldRef.current)
                                }
                            >
                                {t('classes.invite.copyLink')}
                            </Button>
                        </Stack>
                    </Stack>
                    <Stack spacing={1} alignItems="center">
                        {/* Dark on white, so it scans in dark mode too. */}
                        <Box sx={{ bgcolor: '#FFFFFF', p: 1, lineHeight: 0 }}>
                            <QRCodeSVG
                                value={joinUrl}
                                size={192}
                                marginSize={4}
                                level="M"
                                bgColor="#FFFFFF"
                                fgColor="#000000"
                                title={t('classes.invite.qrAlt', { name })}
                            />
                        </Box>
                        <Typography variant="body2" color="text.secondary">
                            {t('classes.invite.qrCaption')}
                        </Typography>
                    </Stack>
                </Stack>
            </Stack>
        </Paper>
    );
};

export default InvitePanel;

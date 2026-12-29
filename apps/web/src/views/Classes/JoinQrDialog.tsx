import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Dialog, Stack, Typography } from '@mui/material';
import { QRCodeCanvas, QRCodeSVG } from 'qrcode.react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import { downloadFile, safeFileNamePart } from 'shared/utilities/general';
import { type ClassDetail, useClass } from 'state/api/classesAPI';
import JoinPoster from './JoinPoster';
import { joinCodeInfo } from './joinCode';

const REFRESH_MS = 30_000;
const IMAGE_PX = 1024;
const TITLE_ID = 'join-qr-title';

// Browsers that block canvas reading hand back a blank or random image
// without an error. A real QR code's middle row is nearly all black or white,
// with some of each; the rest is smoothed module edges.
const readsBackAsQr = (canvas: HTMLCanvasElement): boolean => {
    const { width, height } = canvas;
    const context = canvas.getContext('2d');
    if (!context || width === 0) return false;
    const { data } = context.getImageData(0, height >> 1, width, 1);
    let black = 0;
    let white = 0;
    for (let i = 0; i < data.length; i += 4) {
        if (data[i]! < 32) black++;
        else if (data[i]! > 223) white++;
    }
    return black > 0 && white > 0 && black + white > width * 0.8;
};

type Props = { cls: ClassDetail; onClose: () => void };

// The join code for a projector, a wall or a slide. Mount it only while open,
// so the print markup goes away with it.
const JoinQrDialog = ({ cls, onClose }: Props) => {
    const { t } = useTranslation();
    const { refetch } = useClass(cls.id);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [now, setNow] = useState(() => Date.now());
    // Bumped by each Print click, so the poster can be printed again.
    const [printSeq, setPrintSeq] = useState(0);
    const { shown, joinUrl, address, closed } = joinCodeInfo(cls, now);
    const qrAlt = t('classes.invite.qrAlt', { name: cls.name });

    useEffect(() => {
        if (printSeq > 0) window.print();
    }, [printSeq]);

    // A projected view can stay up for a whole lesson. The clock is separate
    // because a refetch that changes nothing doesn't render again.
    useEffect(() => {
        void refetch();
        const timer = setInterval(() => {
            setNow(Date.now());
            void refetch();
        }, REFRESH_MS);
        return () => clearInterval(timer);
    }, [refetch]);

    const download = () => {
        const failed = () =>
            toast.error(t('classes.invite.large.downloadFailed'));
        const canvas = canvasRef.current;
        if (!canvas || !readsBackAsQr(canvas)) {
            failed();
            return;
        }
        canvas.toBlob((blob) => {
            if (!blob) {
                failed();
                return;
            }
            const name = safeFileNamePart(cls.name, 'class');
            downloadFile(blob, `Quizaroni_${name}_QR.png`, 'image/png');
        }, 'image/png');
    };

    return (
        <Dialog open fullScreen onClose={onClose} aria-labelledby={TITLE_ID}>
            <Stack
                direction="row"
                flexWrap="wrap"
                useFlexGap
                spacing={1}
                sx={{ p: 2 }}
            >
                <Button onClick={onClose} sx={{ mr: 'auto' }}>
                    {t('buttons.close')}
                </Button>
                <Button variant="outlined" onClick={download}>
                    {t('classes.invite.large.download')}
                </Button>
                <Button
                    variant="outlined"
                    onClick={() => setPrintSeq((n) => n + 1)}
                >
                    {t('classes.invite.large.print')}
                </Button>
            </Stack>
            <Stack
                direction={{ xs: 'column', sm: 'row' }}
                alignItems="center"
                justifyContent="center"
                spacing={{ xs: 2, sm: 4 }}
                sx={{ flexGrow: 1, px: 3, pb: 3 }}
            >
                {/* Dark on white, so it scans in dark mode too. */}
                <Box
                    sx={{
                        flexShrink: 0,
                        lineHeight: 0,
                        bgcolor: '#FFFFFF',
                        width: {
                            xs: 'max(200px, min(100vw - 3rem, 60vh))',
                            sm: 'max(200px, min(50vw, 100vh - 8rem))',
                        },
                    }}
                >
                    <QRCodeSVG
                        value={joinUrl}
                        marginSize={4}
                        level="M"
                        bgColor="#FFFFFF"
                        fgColor="#000000"
                        title={qrAlt}
                        style={{ width: '100%', height: 'auto' }}
                    />
                </Box>
                <Stack
                    spacing={2}
                    sx={{
                        minWidth: 0,
                        maxWidth: '100%',
                        textAlign: { xs: 'center', sm: 'start' },
                    }}
                >
                    <Typography
                        id={TITLE_ID}
                        component="h2"
                        dir="auto"
                        sx={{
                            fontSize: 'calc(1rem + 2vw)',
                            fontWeight: 700,
                            lineHeight: 1.2,
                            overflowWrap: 'anywhere',
                        }}
                    >
                        {t('classes.join.title', { name: cls.name })}
                    </Typography>
                    <Typography
                        component="p"
                        dir="ltr"
                        sx={{
                            fontFamily: 'monospace',
                            fontSize: 'calc(1rem + 4vw)',
                            fontWeight: 700,
                            lineHeight: 1.2,
                            whiteSpace: 'nowrap',
                        }}
                    >
                        {shown}
                    </Typography>
                    <Box sx={{ fontSize: 'calc(0.75rem + 1.6vw)' }}>
                        <Typography component="p" sx={{ fontSize: 'inherit' }}>
                            {t('classes.invite.large.goTo')}
                        </Typography>
                        <Typography
                            component="p"
                            dir="ltr"
                            sx={{
                                fontSize: 'inherit',
                                fontWeight: 700,
                                overflowWrap: 'anywhere',
                            }}
                        >
                            {address}
                        </Typography>
                    </Box>
                    {closed && (
                        <Alert severity="warning">
                            {t('classes.invite.large.closed')}
                        </Alert>
                    )}
                </Stack>
            </Stack>
            {/* Drawn at the same size on every screen: the library multiplies
                by the pixel ratio. */}
            <QRCodeCanvas
                ref={canvasRef}
                value={joinUrl}
                size={IMAGE_PX / (window.devicePixelRatio || 1)}
                marginSize={4}
                level="M"
                bgColor="#FFFFFF"
                fgColor="#000000"
                style={{ display: 'none' }}
            />
            {printSeq > 0 && <JoinPoster cls={cls} />}
        </Dialog>
    );
};

export default JoinQrDialog;

import { Pause, PlayArrow } from '@mui/icons-material';
import { Tooltip } from '@mui/material';
import { Item, PlayButton } from 'components/CardMedia/playButton';
import { useKeepPress } from 'components/CardMedia/useKeepPress';
import { useTranslation } from 'react-i18next';
import { useGifPlayback } from './gifPlayback';

/** Pauses or plays every GIF in the app. */
const GifPlaybackButton = ({ color }: { color?: string }) => {
    const { t } = useTranslation();
    const { playing, toggle } = useGifPlayback();
    const label = playing
        ? t('imageGallery.pauseAnimations')
        : t('imageGallery.playAnimations');
    return (
        <Item ref={useKeepPress()} style={{ color }}>
            <Tooltip title={label}>
                <PlayButton type="button" aria-label={label} onClick={toggle}>
                    {playing ? <Pause /> : <PlayArrow />}
                </PlayButton>
            </Tooltip>
        </Item>
    );
};

export default GifPlaybackButton;

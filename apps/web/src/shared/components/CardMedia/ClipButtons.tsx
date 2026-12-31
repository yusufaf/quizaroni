import { PlayArrow, Stop } from '@mui/icons-material';
import { Tooltip, Typography } from '@mui/material';
import { styled } from '@mui/material/styles';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
    playSounds,
    stopCardAudio,
    useClipState,
} from 'shared/audio/cardAudio';
import type { CardFileMetadata } from 'shared/types';
import type { ListenText } from 'shared/utilities/cardLanguage';
import ListenButton from './ListenButton';
import { Item, PlayButton } from './playButton';
import { useKeepPress } from './useKeepPress';

const Row = styled('div')({
    display: 'flex',
    flexWrap: 'wrap',
    gap: '0.5rem',
    marginTop: '0.75rem',
    marginBottom: '0.75rem',
});

type ClipButtonProps = {
    clip: CardFileMetadata;
    /** Its number, on a side with several clips. */
    number?: number;
};

const ClipButton = ({ clip, number }: ClipButtonProps) => {
    const { t } = useTranslation();
    const { playing, failed } = useClipState(clip);
    const stop = useRef<() => void>();
    useEffect(() => () => stop.current?.(), []);

    const isTerm = clip.association === 'term';
    const action = playing
        ? isTerm
            ? t('cardAudio.stopTerm')
            : t('cardAudio.stopDefinition')
        : isTerm
          ? t('cardAudio.playTerm')
          : t('cardAudio.playDefinition');
    const label = number ? `${action} ${number}` : action;

    return (
        <Item>
            <Tooltip title={label}>
                <PlayButton
                    type="button"
                    aria-label={label}
                    onClick={() => {
                        // Something else may have started it, such as Audio.
                        if (playing) stopCardAudio();
                        else
                            stop.current = playSounds([{ kind: 'clip', clip }]);
                    }}
                >
                    {playing ? <Stop /> : <PlayArrow />}
                    {number}
                </PlayButton>
            </Tooltip>
            <Typography
                variant="caption"
                component="span"
                role="status"
                sx={{ '&:not(:empty)': { ml: '0.5rem' } }}
            >
                {failed && t('cardAudio.failed')}
            </Typography>
        </Item>
    );
};

/**
 * Play buttons for a card side's clips, or Listen for a side without any. File
 * names are never shown.
 */
const ClipButtons = ({
    clips,
    listen,
    centered = false,
}: {
    clips: CardFileMetadata[];
    listen?: ListenText;
    centered?: boolean;
}) => {
    const setRow = useKeepPress();

    if (clips.length === 0 && !listen) return null;
    return (
        // Not a control: it only keeps clicks from flipping the card.
        <Row
            ref={setRow}
            role="presentation"
            style={centered ? { justifyContent: 'center' } : undefined}
            onClick={(e) => e.stopPropagation()}
        >
            {clips.map((clip, i) => (
                <ClipButton
                    key={clip.key}
                    clip={clip}
                    number={clips.length > 1 ? i + 1 : undefined}
                />
            ))}
            {clips.length === 0 && listen && <ListenButton {...listen} />}
        </Row>
    );
};

export default ClipButtons;

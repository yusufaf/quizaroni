import { PlayArrow, Stop } from '@mui/icons-material';
import { Tooltip, Typography } from '@mui/material';
import { styled } from '@mui/material/styles';
import { useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
    playSounds,
    stopCardAudio,
    useClipState,
} from 'shared/audio/cardAudio';
import type { CardFileMetadata } from 'shared/types';

const Row = styled('div')({
    display: 'flex',
    flexWrap: 'wrap',
    gap: '0.5rem',
    marginTop: '0.75rem',
    marginBottom: '0.75rem',
});

const Item = styled('div')({
    display: 'flex',
    alignItems: 'center',
});

// Takes the text's own color, which is readable on every card face.
const PlayButton = styled('button')({
    font: 'inherit',
    color: 'inherit',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '0.25rem',
    minWidth: '2.75rem',
    height: '2.75rem',
    padding: '0 0.5rem',
    background: 'none',
    border: '0.125rem solid currentColor',
    borderRadius: '1.375rem',
    cursor: 'pointer',
    '&:focus-visible': {
        outline: '0.1875rem solid currentColor',
        outlineOffset: '0.125rem',
    },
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
 * Keeps a press from the card behind the buttons. A flashcard starts dragging
 * from a native listener, which stopping React's event wouldn't keep it from.
 * And a press that slides off a button before it ends is sent to the card as a
 * click, which would flip it.
 */
const keepPress = (press: Event) => {
    press.stopPropagation();
    const row = press.currentTarget as Node;
    const keepClick = (click: Event) => {
        if (!row.contains(click.target as Node)) click.stopPropagation();
    };
    // The click comes right after the release, before the timer.
    const release = () => setTimeout(done);
    const done = () => {
        window.removeEventListener('click', keepClick, true);
        window.removeEventListener('pointerup', release, true);
        window.removeEventListener('pointercancel', release, true);
    };
    window.addEventListener('click', keepClick, true);
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
};

/** Play buttons for a card side's clips. File names are never shown. */
const ClipButtons = ({
    clips,
    centered = false,
}: {
    clips: CardFileMetadata[];
    centered?: boolean;
}) => {
    const row = useRef<HTMLDivElement | null>(null);
    const setRow = useCallback((node: HTMLDivElement | null) => {
        row.current?.removeEventListener('pointerdown', keepPress);
        node?.addEventListener('pointerdown', keepPress);
        row.current = node;
    }, []);

    if (clips.length === 0) return null;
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
        </Row>
    );
};

export default ClipButtons;

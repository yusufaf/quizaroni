import { styled } from '@mui/material/styles';
import { type ReactElement, useLayoutEffect, useRef, useState } from 'react';
import { useGifPlayback } from './gifPlayback';

const Frame = styled('span')({
    position: 'relative',
    display: 'block',
    // Inline, it would leave a gap below itself.
    '& img': { display: 'block' },
    // Transparent, not hidden: a hidden lazy image might never load, and
    // screen readers would lose its text.
    '&[data-still="true"] img': { opacity: 0 },
});

const Still = styled('canvas')({
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    // Clicks are for the image underneath.
    pointerEvents: 'none',
});

type Props = {
    /** Other images are shown as they are. */
    isGif: boolean;
    /** The image's own `object-fit`. */
    fit: 'cover' | 'contain';
    /** One `<img>`. */
    children: ReactElement;
};

/** Browsers can't stop a GIF, so while paused a still frame replaces it. */
const PausableGif = ({ fit, children }: Omit<Props, 'isGif'>) => {
    const { playing } = useGifPlayback();
    const frame = useRef<HTMLSpanElement>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const [drawn, setDrawn] = useState(false);

    useLayoutEffect(() => {
        const image = frame.current?.querySelector('img');
        if (playing || !image) return;
        const draw = () => {
            const still = canvas.current;
            const context = still?.getContext('2d');
            if (!still || !context || !image.naturalWidth) return;
            still.width = image.naturalWidth;
            still.height = image.naturalHeight;
            context.drawImage(image, 0, 0);
            setDrawn(true);
        };
        if (image.complete) draw();
        image.addEventListener('load', draw);
        return () => {
            image.removeEventListener('load', draw);
            setDrawn(false);
        };
    }, [playing]);

    const still = !playing && drawn;
    return (
        <Frame
            ref={frame}
            data-still={still}
            style={
                fit === 'cover'
                    ? { width: '100%', height: '100%' }
                    : // The image's own background is transparent with it.
                      { maxWidth: '100%', backgroundColor: 'white' }
            }
        >
            {children}
            <Still
                ref={canvas}
                aria-hidden
                style={{
                    objectFit: fit,
                    visibility: still ? 'visible' : 'hidden',
                }}
            />
        </Frame>
    );
};

const GifFrame = ({ isGif, fit, children }: Props) =>
    isGif ? <PausableGif fit={fit}>{children}</PausableGif> : children;

export default GifFrame;

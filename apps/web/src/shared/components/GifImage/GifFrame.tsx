import { styled } from '@mui/material/styles';
import { type ReactElement, useLayoutEffect, useRef, useState } from 'react';
import { useGifPlayback } from './gifPlayback';

// Past a browser's canvas limit, as low as 4096 x 4096, nothing is drawn.
const MAX_STILL_SIDE = 1600;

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
    /** Whether the image fills its parent, or has its own size. */
    fill?: boolean;
    /** One `<img>`. */
    children: ReactElement;
};

/** Browsers can't stop a GIF, so while paused a still frame replaces it. */
const PausableGif = ({
    fit,
    fill = fit === 'cover',
    children,
}: Omit<Props, 'isGif'>) => {
    const { playing } = useGifPlayback();
    const frame = useRef<HTMLSpanElement>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const [canDraw, setCanDraw] = useState(true);

    useLayoutEffect(() => {
        const image = frame.current?.querySelector('img');
        if (playing || !image) return;
        const still = canvas.current;
        const context = still?.getContext('2d');
        if (!still || !context) {
            setCanDraw(false);
            return;
        }
        const draw = () => {
            const { naturalWidth: width, naturalHeight: height } = image;
            if (!width || !height) return;
            const scale = Math.min(1, MAX_STILL_SIDE / Math.max(width, height));
            still.width = Math.ceil(width * scale);
            still.height = Math.ceil(height * scale);
            context.drawImage(image, 0, 0, still.width, still.height);
        };
        if (image.complete) draw();
        image.addEventListener('load', draw);
        return () => image.removeEventListener('load', draw);
    }, [playing]);

    // From the start, since a GIF already moves while it downloads.
    const still = !playing && canDraw;
    return (
        <Frame
            ref={frame}
            data-still={still}
            style={
                fill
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

const GifFrame = ({ isGif, children, ...props }: Props) =>
    isGif ? <PausableGif {...props}>{children}</PausableGif> : children;

export default GifFrame;

import { Typography } from '@mui/material';
import ImageGallery from 'components/ImageGallery/ImageGallery';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import type { CardFileMetadata, CardSide } from 'shared/types';
import {
    clipsOn,
    fileKind,
    filesOn,
    imagesOn,
} from 'shared/utilities/cardFiles';
import ClipButtons from './ClipButtons';

type Props = Omit<ComponentProps<typeof ImageGallery>, 'files'> & {
    /** All the card's files; only the ones on `side` are shown. */
    files: CardFileMetadata[] | undefined;
    side: CardSide;
    /** Leaves out images only: a clip isn't one. */
    hideImages?: boolean;
};

/** The images and audio clips on one side of a card. */
const CardMedia = ({ files, side, hideImages = false, ...gallery }: Props) => {
    const { t } = useTranslation();
    return (
        <>
            <ClipButtons clips={clipsOn(files, side)} />
            {!hideImages && (
                <ImageGallery files={imagesOn(files, side)} {...gallery} />
            )}
            {filesOn(files, side).some(
                (file) => fileKind(file) === 'unsupported'
            ) && (
                <Typography variant="caption" component="p">
                    {t('cardAudio.unsupported')}
                </Typography>
            )}
        </>
    );
};

export default CardMedia;

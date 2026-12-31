import { BrokenImage, Close as CloseIcon } from '@mui/icons-material';
import { Dialog, IconButton, Typography } from '@mui/material';
import { CreditDetails, CreditLine } from 'components/ImageCredit/ImageCredit';
import GifFrame from 'components/GifImage/GifFrame';
import GifPlaybackButton from 'components/GifImage/GifPlaybackButton';
import { CardFileMetadata } from 'shared/types';
import { isGif } from 'shared/utilities/cardFiles';
import { formatBytes } from 'utilities/general';
import { useTranslation } from 'react-i18next';
import { dateLocale } from 'i18n/languages';
import { useId, useState } from 'react';
// `@mui/material/styles` rather than `@mui/system`: only the former's Theme
// carries `shadows`, which the hover style below reads.
import { styled } from '@mui/material/styles';

const GalleryGrid = styled('div')<{ columns: number }>(({ columns }) => ({
    display: 'flex',
    flexWrap: 'wrap',
    gap: '0.75rem',
    marginTop: '0.75rem',
    marginBottom: '0.75rem',
}));

const GalleryImage = styled('button')<{ maxHeight: string }>(
    ({ theme, maxHeight }) => ({
        padding: 0,
        font: 'inherit',
        position: 'relative',
        width: '10rem',
        height: '7rem',
        borderRadius: '0.5rem',
        overflow: 'hidden',
        cursor: 'pointer',
        transition: 'transform 0.2s ease, box-shadow 0.2s ease',
        backgroundColor: theme.palette.grey[100],
        border: `1px solid ${theme.palette.divider}`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        '&:hover': {
            transform: 'scale(1.02)',
            boxShadow: theme.shadows[4],
        },
        '&:focus-visible': {
            outline: '0.1875rem solid currentColor',
            outlineOffset: '0.125rem',
        },
    })
);

const GalleryItem = styled('div')({
    display: 'flex',
    flexDirection: 'column',
});

const StyledImage = styled('img')({
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    display: 'block',
});

const BrokenImageContainer = styled('div')(({ theme }) => ({
    width: '100%',
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '0.5rem',
    color: theme.palette.text.secondary,
    padding: '1rem',
}));

const LightboxContent = styled('div')({
    position: 'relative',
    width: '100%',
    boxSizing: 'border-box',
    // The top row is the close button's.
    padding: '4.5rem 1rem 1rem',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '1rem',
    backgroundColor: 'rgba(0, 0, 0, 0.9)',
});

const LightboxImage = styled('img', {
    shouldForwardProp: (prop) => prop !== 'credited',
})<{ credited: boolean }>(({ credited }) => ({
    maxWidth: '100%',
    // Leaves room for the close button and the text in a 95vh dialog. On a
    // short screen the image keeps a usable size and the dialog scrolls.
    maxHeight: `max(8rem, calc(95vh - ${credited ? 18 : 10}rem))`,
    objectFit: 'contain',
    // Diagrams are often dark lines on a transparent background.
    backgroundColor: 'white',
}));

const CloseButton = styled(IconButton)({
    position: 'absolute',
    top: '1rem',
    right: '1rem',
    color: 'white',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    '&:hover': {
        backgroundColor: 'rgba(0, 0, 0, 0.7)',
    },
});

const CaptionBar = styled('div')({
    maxWidth: '100%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: '0.5rem 1.5rem',
});

const CaptionMetadata = styled('div')({
    display: 'flex',
    alignItems: 'center',
    gap: '1rem',
    color: 'rgba(255, 255, 255, 0.7)',
    flexShrink: 0,
});

interface ImageGalleryProps {
    files: CardFileMetadata[];
    maxHeight?: string;
    onImageClick?: (file: CardFileMetadata) => void;
    onLightboxChange?: (isOpen: boolean) => void;
    /** Shows a generic name, where the file name could give the answer away. */
    hideNames?: boolean;
    /** The card's own text color, where it has one. */
    textColor?: string;
}

const formatUploadDate = (isoDate: string, locale?: string): string => {
    const date = new Date(isoDate);
    return date.toLocaleDateString(dateLocale(locale), {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
    });
};

const ImageGallery = ({
    files,
    maxHeight = '18.75rem',
    onImageClick,
    onLightboxChange,
    hideNames = false,
    textColor,
}: ImageGalleryProps) => {
    const { t, i18n } = useTranslation();
    const [lightboxOpen, setLightboxOpen] = useState(false);
    const [selectedImage, setSelectedImage] = useState<CardFileMetadata | null>(
        null
    );
    const [imageErrors, setImageErrors] = useState<Set<string>>(new Set());

    const captionId = useId();

    const baseName = (file: CardFileMetadata) => {
        if (!hideNames) return file.name;
        return file.association === 'term'
            ? t('publicView.termImage')
            : t('publicView.definitionImage');
    };

    // Generic names repeat, so images that share one are numbered.
    const nameOf = (file: CardFileMetadata) => {
        const name = baseName(file);
        const sameName = files.filter((f) => baseName(f) === name);
        return sameName.length > 1
            ? `${name} ${sameName.findIndex((f) => f.key === file.key) + 1}`
            : name;
    };

    const handleImageClick = (file: CardFileMetadata) => {
        setSelectedImage(file);
        setLightboxOpen(true);
        onLightboxChange?.(true);
        onImageClick?.(file);
    };

    const handleCloseLightbox = (
        e?: React.MouseEvent | React.SyntheticEvent
    ) => {
        e?.stopPropagation();
        setLightboxOpen(false);
        setSelectedImage(null);
        onLightboxChange?.(false);
    };

    const handleImageError = (fileKey: string) => {
        setImageErrors((prev) => new Set(prev).add(fileKey));
    };

    if (!files || files.length === 0) {
        return null;
    }

    return (
        // Not a control: it only keeps clicks on the gallery from reaching
        // the card behind it.
        <div
            role="presentation"
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
        >
            <GalleryGrid columns={files.length === 1 ? 1 : 2}>
                {files.map((file) => (
                    <GalleryItem key={file.key}>
                        <GalleryImage
                            type="button"
                            aria-label={
                                imageErrors.has(file.key)
                                    ? `${t('imageGallery.loadFailed')}: ${nameOf(file)}`
                                    : t('imageGallery.open', {
                                          name: nameOf(file),
                                      })
                            }
                            maxHeight={maxHeight}
                            onClick={() => handleImageClick(file)}
                        >
                            {imageErrors.has(file.key) ? (
                                <BrokenImageContainer>
                                    <BrokenImage fontSize="large" />
                                    <Typography variant="caption">
                                        {t('imageGallery.loadFailed')}
                                    </Typography>
                                    <Typography
                                        variant="caption"
                                        sx={{ fontSize: '0.625rem' }}
                                    >
                                        {nameOf(file)}
                                    </Typography>
                                </BrokenImageContainer>
                            ) : (
                                <GifFrame isGif={isGif(file)} fit="cover">
                                    <StyledImage
                                        src={file.signedURL}
                                        alt={nameOf(file)}
                                        loading="lazy"
                                        onError={() =>
                                            handleImageError(file.key)
                                        }
                                    />
                                </GifFrame>
                            )}
                        </GalleryImage>
                        <CreditLine file={file} color={textColor} />
                    </GalleryItem>
                ))}
            </GalleryGrid>
            {files.some(
                (file) => isGif(file) && !imageErrors.has(file.key)
            ) && <GifPlaybackButton color={textColor} />}

            {/* Lightbox Modal */}
            <Dialog
                open={lightboxOpen}
                aria-labelledby={captionId}
                onClose={() => handleCloseLightbox()}
                maxWidth={false}
                fullWidth
                onClick={(e) => e.stopPropagation()}
                PaperProps={{
                    style: {
                        backgroundColor: 'transparent',
                        boxShadow: 'none',
                        maxWidth: '95vw',
                        maxHeight: '95vh',
                    },
                }}
                slotProps={{
                    backdrop: {
                        onClick: (e) => e.stopPropagation(),
                    },
                }}
            >
                {selectedImage && (
                    <LightboxContent
                        onClick={handleCloseLightbox}
                        onMouseDown={(e) => e.stopPropagation()}
                    >
                        <CloseButton
                            onClick={handleCloseLightbox}
                            onMouseDown={(e) => e.stopPropagation()}
                            size="large"
                            aria-label={t('buttons.close')}
                        >
                            <CloseIcon />
                        </CloseButton>
                        <GifFrame isGif={isGif(selectedImage)} fit="contain">
                            <LightboxImage
                                src={selectedImage.signedURL}
                                alt={nameOf(selectedImage)}
                                credited={!!selectedImage.credit}
                                onClick={(e) => e.stopPropagation()}
                            />
                        </GifFrame>
                        <CaptionBar onClick={(e) => e.stopPropagation()}>
                            {isGif(selectedImage) && (
                                <GifPlaybackButton color="white" />
                            )}
                            <Typography
                                id={captionId}
                                variant="body2"
                                sx={{ color: 'white' }}
                                noWrap
                            >
                                {nameOf(selectedImage)}
                            </Typography>
                            <CaptionMetadata>
                                {selectedImage.size > 0 && (
                                    <Typography variant="caption">
                                        {formatBytes(selectedImage.size)}
                                    </Typography>
                                )}
                                {selectedImage.uploadedAt && (
                                    <Typography variant="caption">
                                        {t('imageGallery.uploaded', {
                                            date: formatUploadDate(
                                                selectedImage.uploadedAt,
                                                i18n.resolvedLanguage
                                            ),
                                        })}
                                    </Typography>
                                )}
                            </CaptionMetadata>
                        </CaptionBar>
                        <div
                            role="presentation"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <CreditDetails
                                file={selectedImage}
                                // Its address names the image too.
                                hideSource={hideNames}
                                hideTitle={
                                    hideNames ||
                                    selectedImage.credit?.title ===
                                        selectedImage.name
                                }
                            />
                        </div>
                    </LightboxContent>
                )}
            </Dialog>
        </div>
    );
};

export default ImageGallery;

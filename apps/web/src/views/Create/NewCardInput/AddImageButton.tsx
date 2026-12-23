import {
    AddPhotoAlternate,
    ImageSearch as ImageSearchIcon,
    Upload as UploadIcon,
} from '@mui/icons-material';
import {
    IconButton,
    ListItemIcon,
    ListItemText,
    Menu,
    MenuItem,
    Tooltip,
    Typography,
} from '@mui/material';
import { type RefObject, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

type Props = {
    association: 'term' | 'definition';
    buttonRef: RefObject<HTMLButtonElement>;
    cardNumber: number;
    /** False for a set that was never saved: images need a stored set. */
    isSetSaved: boolean;
    onSearch: () => void;
    onUpload: () => void;
    searchEnabled: boolean;
};

/** Uploads directly, or offers upload and search when search is on. */
const AddImageButton = ({
    association,
    buttonRef,
    cardNumber,
    isSetSaved,
    onSearch,
    onUpload,
    searchEnabled,
}: Props) => {
    const { t } = useTranslation();
    const menuId = useId();
    const hintId = useId();
    const [open, setOpen] = useState(false);

    const choose = (action: () => void) => () => {
        setOpen(false);
        action();
    };

    return (
        <>
            <Tooltip
                title={
                    searchEnabled
                        ? t('create.addImage')
                        : t('create.uploadImage')
                }
                placement="top"
            >
                <IconButton
                    ref={buttonRef}
                    onClick={searchEnabled ? () => setOpen(true) : onUpload}
                    size="small"
                    aria-label={
                        association === 'term'
                            ? t('create.addImageToTerm', { number: cardNumber })
                            : t('create.addImageToDefinition', {
                                  number: cardNumber,
                              })
                    }
                    aria-haspopup={searchEnabled ? 'menu' : undefined}
                    aria-expanded={searchEnabled ? open : undefined}
                    aria-controls={open ? menuId : undefined}
                >
                    <AddPhotoAlternate fontSize="small" />
                </IconButton>
            </Tooltip>
            <Menu
                id={menuId}
                anchorEl={() => buttonRef.current!}
                open={open}
                onClose={() => setOpen(false)}
                MenuListProps={{
                    'aria-describedby': isSetSaved ? undefined : hintId,
                }}
            >
                <MenuItem onClick={choose(onUpload)} disabled={!isSetSaved}>
                    <ListItemIcon>
                        <UploadIcon fontSize="small" />
                    </ListItemIcon>
                    <ListItemText>{t('create.uploadImage')}</ListItemText>
                </MenuItem>
                <MenuItem onClick={choose(onSearch)} disabled={!isSetSaved}>
                    <ListItemIcon>
                        <ImageSearchIcon fontSize="small" />
                    </ListItemIcon>
                    <ListItemText>{t('imageSearch.title')}</ListItemText>
                </MenuItem>
                {!isSetSaved && (
                    <Typography
                        component="li"
                        role="none"
                        id={hintId}
                        variant="body2"
                        sx={{ px: 2, py: 1, maxWidth: '16rem' }}
                    >
                        {t('create.saveSetForImages')}
                    </Typography>
                )}
            </Menu>
        </>
    );
};

export default AddImageButton;

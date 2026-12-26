import {
    AddPhotoAlternate,
    ImageSearch as ImageSearchIcon,
    Upload as UploadIcon,
} from '@mui/icons-material';
import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import AddFileButton from './AddFileButton';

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
    return (
        <AddFileButton
            buttonRef={buttonRef}
            icon={<AddPhotoAlternate fontSize="small" />}
            label={
                association === 'term'
                    ? t('create.addImageToTerm', { number: cardNumber })
                    : t('create.addImageToDefinition', { number: cardNumber })
            }
            menuTooltip={t('create.addImage')}
            blockedHint={isSetSaved ? undefined : t('create.saveSetForImages')}
            choices={[
                {
                    icon: <UploadIcon fontSize="small" />,
                    text: t('create.uploadImage'),
                    onChoose: onUpload,
                },
                ...(searchEnabled
                    ? [
                          {
                              icon: <ImageSearchIcon fontSize="small" />,
                              text: t('imageSearch.title'),
                              onChoose: onSearch,
                          },
                      ]
                    : []),
            ]}
        />
    );
};

export default AddImageButton;

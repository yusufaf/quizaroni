import {
    AddPhotoAlternate,
    ImageSearch as ImageSearchIcon,
    Upload as UploadIcon,
} from '@mui/icons-material';
import { memo, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { CardSide } from 'shared/types';
import AddFileButton from './AddFileButton';
import { CardNumberText } from './cardNumber';

type Props = {
    association: CardSide;
    buttonRef: RefObject<HTMLButtonElement>;
    /** False for a set that was never saved: images need a stored set. */
    isSetSaved: boolean;
    onSearch: (association: CardSide) => void;
    onUpload: (association: CardSide, kind: 'image') => void;
    searchEnabled: boolean;
};

/** Uploads directly, or offers upload and search when search is on. */
const AddImageButton = ({
    association,
    buttonRef,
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
                <CardNumberText>
                    {(number) =>
                        association === 'term'
                            ? t('create.addImageToTerm', { number })
                            : t('create.addImageToDefinition', { number })
                    }
                </CardNumberText>
            }
            menuTooltip={t('create.addImage')}
            blockedHint={isSetSaved ? undefined : t('create.saveSetForImages')}
            choices={[
                {
                    icon: <UploadIcon fontSize="small" />,
                    text: t('create.uploadImage'),
                    onChoose: () => onUpload(association, 'image'),
                },
                ...(searchEnabled
                    ? [
                          {
                              icon: <ImageSearchIcon fontSize="small" />,
                              text: t('imageSearch.title'),
                              onChoose: () => onSearch(association),
                          },
                      ]
                    : []),
            ]}
        />
    );
};

export default memo(AddImageButton);

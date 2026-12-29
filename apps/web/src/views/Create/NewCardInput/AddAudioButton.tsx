import {
    AudioFile,
    Mic as MicIcon,
    Upload as UploadIcon,
} from '@mui/icons-material';
import { memo, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { canRecord } from 'shared/audio/recorder/useRecorder';
import type { CardSide } from 'shared/types';
import AddFileButton from './AddFileButton';
import { CardNumberText } from './cardNumber';

type Props = {
    association: CardSide;
    buttonRef: RefObject<HTMLButtonElement>;
    /** False for a set that was never saved: clips need a stored set. */
    isSetSaved: boolean;
    onRecord: (association: CardSide) => void;
    onUpload: (association: CardSide, kind: 'audio') => void;
};

/** Offers upload and recording, or only upload without a microphone API. */
const AddAudioButton = ({
    association,
    buttonRef,
    isSetSaved,
    onRecord,
    onUpload,
}: Props) => {
    const { t } = useTranslation();
    return (
        <AddFileButton
            buttonRef={buttonRef}
            icon={<AudioFile fontSize="small" />}
            label={
                <CardNumberText>
                    {(number) =>
                        association === 'term'
                            ? t('create.addAudioToTerm', { number })
                            : t('create.addAudioToDefinition', { number })
                    }
                </CardNumberText>
            }
            menuTooltip={t('create.addAudio')}
            blockedHint={isSetSaved ? undefined : t('create.saveSetForAudio')}
            choices={[
                {
                    icon: <UploadIcon fontSize="small" />,
                    text: t('create.uploadAudio'),
                    onChoose: () => onUpload(association, 'audio'),
                },
                ...(canRecord()
                    ? [
                          {
                              icon: <MicIcon fontSize="small" />,
                              text: t('create.recordAudio'),
                              onChoose: () => onRecord(association),
                          },
                      ]
                    : []),
            ]}
        />
    );
};

export default memo(AddAudioButton);

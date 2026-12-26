import {
    AudioFile,
    Mic as MicIcon,
    Upload as UploadIcon,
} from '@mui/icons-material';
import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { canRecord } from 'shared/audio/recorder/useRecorder';
import AddFileButton from './AddFileButton';

type Props = {
    association: 'term' | 'definition';
    buttonRef: RefObject<HTMLButtonElement>;
    cardNumber: number;
    /** False for a set that was never saved: clips need a stored set. */
    isSetSaved: boolean;
    onRecord: () => void;
    onUpload: () => void;
};

/** Offers upload and recording, or only upload without a microphone API. */
const AddAudioButton = ({
    association,
    buttonRef,
    cardNumber,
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
                association === 'term'
                    ? t('create.addAudioToTerm', { number: cardNumber })
                    : t('create.addAudioToDefinition', { number: cardNumber })
            }
            menuTooltip={t('create.addAudio')}
            blockedHint={isSetSaved ? undefined : t('create.saveSetForAudio')}
            choices={[
                {
                    icon: <UploadIcon fontSize="small" />,
                    text: t('create.uploadAudio'),
                    onChoose: onUpload,
                },
                ...(canRecord()
                    ? [
                          {
                              icon: <MicIcon fontSize="small" />,
                              text: t('create.recordAudio'),
                              onChoose: onRecord,
                          },
                      ]
                    : []),
            ]}
        />
    );
};

export default AddAudioButton;

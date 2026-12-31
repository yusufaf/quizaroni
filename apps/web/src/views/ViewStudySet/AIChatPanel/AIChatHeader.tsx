import { IconButton } from '@mui/material';
import { DeleteOutline, DownloadOutlined } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { AIChatMode, AI_CHAT_MODES } from 'shared/ai/providers';
import { ModeChip } from './styles';
import { SimpleFlexContainer } from 'shared/styles/AppStyles';

type ActionsProps = {
    onClear: () => void;
    onExport: () => void;
    canExport: boolean;
};

export const AIChatActions = ({
    onClear,
    onExport,
    canExport,
}: ActionsProps) => {
    const { t } = useTranslation('ai');

    return (
        <>
            <IconButton
                size="small"
                onClick={onExport}
                disabled={!canExport}
                title={t('aiChat.actions.exportChat')}
            >
                <DownloadOutlined fontSize="small" />
            </IconButton>
            <IconButton
                size="small"
                onClick={onClear}
                title={t('aiChat.messages.clearChat')}
            >
                <DeleteOutline fontSize="small" />
            </IconButton>
        </>
    );
};

type ModesProps = {
    mode: AIChatMode;
    onModeChange: (mode: AIChatMode) => void;
};

export const AIChatModes = ({ mode, onModeChange }: ModesProps) => {
    const { t } = useTranslation('ai');

    return (
        <SimpleFlexContainer
            sx={{
                gap: 1,
                flexWrap: 'wrap',
                px: 2,
                pb: 2,
                borderBottom: 1,
                borderColor: 'divider',
            }}
        >
            {Object.values(AI_CHAT_MODES).map((m) => (
                <ModeChip
                    key={m.id}
                    label={`${m.icon} ${t(`aiChat.modes.${m.id}`)}`}
                    active={mode === m.id}
                    onClick={() => onModeChange(m.id as AIChatMode)}
                    size="small"
                />
            ))}
        </SimpleFlexContainer>
    );
};

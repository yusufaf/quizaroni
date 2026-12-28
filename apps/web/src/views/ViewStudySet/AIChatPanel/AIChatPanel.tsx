import { Fab, Tooltip, Box } from '@mui/material';
import { AutoAwesome } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { Studyset } from 'shared/types';
import { useAIChatStore } from 'state/stores/aiChat';
import { AIChatStyledDrawer } from './styles';
import AIChatDrawer from './AIChatDrawer';
import { AI_PANEL_POSITIONS } from 'shared/constants';
import useAIAllowed from 'hooks/useAIAllowed';

type Props = {
    selectedStudyset: Studyset;
    notesDrawerPosition: 'left' | 'right';
};

const AIChatPanel = ({ selectedStudyset, notesDrawerPosition }: Props) => {
    const { t } = useTranslation('ai');
    const isOpen = useAIChatStore((state) => state.isOpen);
    const togglePanel = useAIChatStore((state) => state.togglePanel);
    const allowed = useAIAllowed(selectedStudyset);

    const aiPanelPosition =
        notesDrawerPosition === 'right'
            ? AI_PANEL_POSITIONS.LEFT
            : AI_PANEL_POSITIONS.RIGHT;

    const fabPosition =
        aiPanelPosition === 'left' ? { left: '1.5rem' } : { right: '1.5rem' };

    if (!allowed) return null;

    return (
        <>
            {!isOpen && (
                <Tooltip
                    title={t('aiChat.openPanel') || 'Open AI Assistant'}
                    placement={aiPanelPosition === 'left' ? 'right' : 'left'}
                >
                    <Fab
                        color="primary"
                        onClick={togglePanel}
                        aria-label={
                            t('aiChat.openPanel') || 'Open AI Assistant'
                        }
                        sx={{
                            position: 'fixed',
                            top: '25rem',
                            ...fabPosition,
                            zIndex: 10, // above other content
                        }}
                    >
                        <AutoAwesome />
                    </Fab>
                </Tooltip>
            )}

            <AIChatStyledDrawer
                anchor={aiPanelPosition as 'left' | 'right'}
                variant="persistent"
                open={isOpen}
            >
                <Box>
                    <AIChatDrawer selectedStudyset={selectedStudyset} />
                </Box>
            </AIChatStyledDrawer>
        </>
    );
};

export default AIChatPanel;

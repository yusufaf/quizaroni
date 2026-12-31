import { useEffect } from 'react';
import { useMediaQuery } from '@mui/material';
import { Studyset } from 'shared/types';
import { useAIChatStore } from 'state/stores/aiChat';
import { useTheme } from 'theme/useTheme';
import AIChatDrawer from './AIChatDrawer';
import useAIAllowed from 'hooks/useAIAllowed';

type Props = {
    selectedStudyset: Studyset;
    side: 'left' | 'right';
};

const AIChatPanel = ({ selectedStudyset, side }: Props) => {
    const { muiTheme } = useTheme();
    const isWideScreen = useMediaQuery(muiTheme.breakpoints.up('lg'));
    const setOpen = useAIChatStore((state) => state.setOpen);
    const allowed = useAIAllowed(selectedStudyset);

    // The store outlives the page, and below `lg` the panel covers it, so a
    // set never opens behind a panel left open on another one.
    useEffect(() => {
        if (!isWideScreen) setOpen(false);
    }, [isWideScreen, selectedStudyset.studysetUUID, setOpen]);

    if (!allowed) return null;

    return <AIChatDrawer selectedStudyset={selectedStudyset} side={side} />;
};

export default AIChatPanel;

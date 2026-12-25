import type { MouseEvent } from 'react';
import { styled } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { MAIN_ID } from 'shared/constants';
import { focusElement } from 'shared/utilities/focusElement';

const StyledSkipLink = styled('a')(({ theme }) => ({
    position: 'fixed',
    top: 'calc(0.5rem + env(safe-area-inset-top, 0px))',
    left: '0.5rem',
    zIndex: theme.zIndex.tooltip,
    padding: '0.75rem 1rem',
    borderRadius: '0.25rem',
    color: theme.palette.text.primary,
    backgroundColor: theme.palette.background.paper,
    transform: 'translateY(-200%)',
    '&:focus': {
        transform: 'none',
        outline: `0.125rem solid ${theme.palette.primary.main}`,
    },
}));

const SkipLink = () => {
    const { t } = useTranslation();

    // Following the hash would add a history entry and drop location.state.
    const handleClick = (event: MouseEvent) => {
        event.preventDefault();
        const main = document.getElementById(MAIN_ID);
        if (main) focusElement(main);
    };

    return (
        <StyledSkipLink href={`#${MAIN_ID}`} onClick={handleClick}>
            {t('nav.skipToContent')}
        </StyledSkipLink>
    );
};

export default SkipLink;

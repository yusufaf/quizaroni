import { type ReactNode, useRef } from 'react';
import { MAIN_ID } from 'shared/constants';
import useFocusOnNavigation from 'shared/hooks/useFocusOnNavigation';
import { MainContent } from 'styles/AppStyles';

// Its own component, so that a navigation doesn't re-render all of App.
const AppMain = ({ children }: { children: ReactNode }) => {
    const mainRef = useRef<HTMLElement>(null);
    useFocusOnNavigation(mainRef);

    return (
        <MainContent id={MAIN_ID} ref={mainRef}>
            {children}
        </MainContent>
    );
};

export default AppMain;

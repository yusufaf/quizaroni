import { type RefObject, useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { focusElement } from 'shared/utilities/focusElement';

const findHeading = (main: HTMLElement) =>
    [...main.querySelectorAll('h1')].find((h1) => h1.textContent?.trim());

/**
 * Moves focus to the new page's h1 when the path changes, so keyboard and
 * screen reader users start at the new page (WCAG 2.4.3). While the page is
 * still loading, focus waits on `main`.
 */
const useFocusOnNavigation = (mainRef: RefObject<HTMLElement>) => {
    const { pathname } = useLocation();
    const navigationType = useNavigationType();
    const handledPathname = useRef(pathname);

    // Not a layout effect: a closing MUI dialog or menu gives focus back in an
    // effect cleanup, which has to run first.
    useEffect(() => {
        const main = mainRef.current;
        if (!main || handledPathname.current === pathname) return;
        handledPathname.current = pathname;

        const active = document.activeElement;
        const pageTookFocus = active !== main && main.contains(active);
        if (pageTookFocus || active?.closest('.MuiModal-root')) return;

        // Going back, the browser restores the scroll position.
        const options = { preventScroll: navigationType === 'POP' };
        const heading = findHeading(main);
        if (heading) {
            focusElement(heading, options);
            return;
        }

        focusElement(main, { preventScroll: true });
        const observer = new MutationObserver(() => {
            const current = document.activeElement;
            if (current !== main && current !== document.body) {
                observer.disconnect();
                return;
            }
            const loadedHeading = findHeading(main);
            if (!loadedHeading) return;
            observer.disconnect();
            focusElement(loadedHeading, options);
        });
        observer.observe(main, {
            childList: true,
            subtree: true,
            characterData: true,
        });
        return () => observer.disconnect();
        // Only a new path counts as a new page.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pathname]);
};

export default useFocusOnNavigation;

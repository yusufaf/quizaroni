import { type RefObject, useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { focusElement } from 'shared/utilities/focusElement';

// Once the user does any of these, moving focus would interrupt them.
const USER_INPUT = ['pointerdown', 'keydown', 'wheel', 'touchstart'];

// Pressing Ctrl alone silences a screen reader, Alt starts a window switch, and
// a repeat can be the key that opened the page.
const isPassiveKey = (event: Event) =>
    event instanceof KeyboardEvent &&
    (event.repeat || ['Control', 'Shift', 'Alt', 'Meta'].includes(event.key));

const findHeading = (main: HTMLElement) =>
    [...main.querySelectorAll('h1')].find((h1) => h1.textContent?.trim());

/**
 * Moves focus to the new page's h1 when the path changes, so keyboard and
 * screen reader users start at the new page (WCAG 2.4.3). While the page is
 * still loading, focus waits on `main`, until the user does something.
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
                stopWaiting();
                return;
            }
            const loadedHeading = findHeading(main);
            if (!loadedHeading) return;
            stopWaiting();
            focusElement(loadedHeading, options);
        });
        const stopWaiting = () => {
            observer.disconnect();
            USER_INPUT.forEach((type) =>
                window.removeEventListener(type, handleInput, true)
            );
        };
        const handleInput = (event: Event) => {
            if (!isPassiveKey(event)) stopWaiting();
        };
        USER_INPUT.forEach((type) =>
            window.addEventListener(type, handleInput, {
                capture: true,
                passive: true,
            })
        );
        observer.observe(main, {
            childList: true,
            subtree: true,
            characterData: true,
        });
        return stopWaiting;
        // Only a new path counts as a new page.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pathname]);
};

export default useFocusOnNavigation;

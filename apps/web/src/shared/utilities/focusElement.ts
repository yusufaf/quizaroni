/**
 * Focuses an element that isn't normally focusable, such as a heading. Its
 * tabindex goes away on blur: with a permanent one, clicking the text or empty
 * space inside the element would focus it.
 */
export const focusElement = (el: HTMLElement, options?: FocusOptions) => {
    if (!el.hasAttribute('tabindex')) {
        el.tabIndex = -1;
        const handleBlur = () => {
            // Switching windows blurs too, but leaves the element active.
            if (document.activeElement === el) return;
            el.removeAttribute('tabindex');
            el.removeEventListener('blur', handleBlur);
        };
        el.addEventListener('blur', handleBlur);
    }
    el.focus(options);
};

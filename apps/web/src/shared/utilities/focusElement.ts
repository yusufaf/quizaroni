/**
 * Focuses an element that isn't normally focusable, such as a heading. Its
 * tabindex goes away on blur: with a permanent one, clicking the text or empty
 * space inside the element would focus it.
 */
export const focusElement = (el: HTMLElement, options?: FocusOptions) => {
    if (!el.hasAttribute('tabindex')) {
        el.tabIndex = -1;
        el.addEventListener('blur', () => el.removeAttribute('tabindex'), {
            once: true,
        });
    }
    el.focus(options);
};

const CONTROL_TYPES = ['radio', 'checkbox', 'range'];

export function isTypingTarget(e: KeyboardEvent): boolean {
    const t = e.target as HTMLElement | null;
    if (!t) return false;
    const tag = t.tagName;
    return (
        (tag === 'INPUT' &&
            !CONTROL_TYPES.includes((t as HTMLInputElement).type)) ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        t.isContentEditable === true
    );
}

/** Enter and Space already press the focused control. */
export function pressesFocusedControl(e: KeyboardEvent): boolean {
    if (e.key !== 'Enter' && e.key !== ' ') return false;
    if (!(e.target instanceof Element)) return false;
    const control = e.target.closest(
        e.key === 'Enter'
            ? 'button, a[href], summary, [role="button"]'
            : 'button, summary, [role="button"]'
    );
    return control !== null && !control.matches(':disabled');
}

/** Keys that change the focused radio, checkbox or slider, even after a click. */
export function changesFocusedControl(e: KeyboardEvent): boolean {
    if (!(e.target instanceof HTMLInputElement)) return false;
    const { type } = e.target;
    if (!CONTROL_TYPES.includes(type)) return false;
    if (type === 'range') {
        return /^(Arrow.+|Home|End|PageUp|PageDown)$/.test(e.key);
    }
    return e.key === ' ' || (type === 'radio' && e.key.startsWith('Arrow'));
}

/** MUI traps focus inside an open dialog, menu or drawer. */
export function isInsideModal(e: KeyboardEvent): boolean {
    return (
        e.target instanceof Element &&
        e.target.closest('.MuiModal-root') !== null
    );
}

/** Shift is intentionally NOT a modifier here (needed for '?'). */
export function hasModifier(e: KeyboardEvent): boolean {
    return Boolean(e.ctrlKey || e.metaKey || e.altKey);
}

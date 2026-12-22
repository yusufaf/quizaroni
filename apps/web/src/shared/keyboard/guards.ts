export function isTypingTarget(e: KeyboardEvent): boolean {
    const t = e.target as HTMLElement | null;
    if (!t) return false;
    const tag = t.tagName;
    return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        t.isContentEditable === true
    );
}

/** Enter and Space already press the focused control, so they belong to it. */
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

import { useEffect, useRef } from 'react';
import { useShortcutRegistry } from './ShortcutRegistry';
import {
    changesFocusedControl,
    hasModifier,
    isInsideModal,
    isTypingTarget,
    pressesFocusedControl,
} from './guards';

const SEQUENCE_TIMEOUT_MS = 800;

export function useGlobalKeyListener(): void {
    const reg = useShortcutRegistry();
    // A click leaves focus on a button too, but whoever clicked Previous and
    // then hits Space means the page's shortcut. Only Tab hands Enter and Space
    // to the focused control. (:focus-visible can't tell: Chromium matches it
    // after a mouse user's next key press.)
    const clickedLastRef = useRef(false);
    const pendingRef = useRef<string | null>(null);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        const clearPending = () => {
            pendingRef.current = null;
            if (timerRef.current) {
                clearTimeout(timerRef.current);
                timerRef.current = null;
            }
        };

        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Tab') clickedLastRef.current = false;
            if (hasModifier(e)) return;
            if (!clickedLastRef.current && pressesFocusedControl(e)) return;
            if (changesFocusedControl(e)) return;
            const typing = isTypingTarget(e);
            // The page behind an open dialog or menu mustn't react to keys.
            const inModal = isInsideModal(e);
            const active = reg
                .getActive()
                .filter((s) => !inModal || s.scope === 'global');

            // Resolve combo, consuming any pending prefix.
            let combo = e.key;
            if (pendingRef.current) {
                combo = `${pendingRef.current} ${e.key}`;
                clearPending();
            }

            const match = active.find(
                (s) =>
                    s.keys.includes(combo) &&
                    (!typing || combo === 'Escape') &&
                    (s.when ? s.when() : true)
            );

            if (match) {
                e.preventDefault();
                match.handler(e);
                return;
            }

            // Start a new two-key sequence if some active binding expects it.
            if (
                !typing &&
                active.some((s) =>
                    s.keys.some((k) => k.startsWith(`${e.key} `))
                )
            ) {
                pendingRef.current = e.key;
                timerRef.current = setTimeout(
                    clearPending,
                    SEQUENCE_TIMEOUT_MS
                );
            }
        };

        const onPointerDown = () => {
            clickedLastRef.current = true;
        };

        window.addEventListener('keydown', onKey);
        // Capture: a handler on the page may stop the event.
        window.addEventListener('pointerdown', onPointerDown, true);
        return () => {
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('pointerdown', onPointerDown, true);
            clearPending();
        };
    }, [reg]);
}

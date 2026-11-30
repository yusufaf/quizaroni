import { useCallback } from 'react';
import { toast } from 'react-toastify';

// select() leaves read-only inputs unselected on iOS Safari.
const selectAll = (input: HTMLInputElement) =>
    input.setSelectionRange(0, input.value.length);

// navigator.clipboard is missing on plain-HTTP origins (a LAN server with
// QZ_INSECURE_COOKIES), so a failed copy selects the text for copying by hand.
export const useCopyText = (messages: {
    copied: string;
    copyManually: string;
}) =>
    useCallback(
        async (text: string, target: HTMLElement | null) => {
            try {
                await navigator.clipboard.writeText(text);
                toast.success(messages.copied, {
                    position: toast.POSITION.BOTTOM_LEFT,
                });
            } catch {
                if (target instanceof HTMLInputElement) {
                    target.focus();
                    selectAll(target);
                } else if (target) {
                    window.getSelection()?.selectAllChildren(target);
                }
                toast.error(messages.copyManually, {
                    position: toast.POSITION.BOTTOM_LEFT,
                });
            }
        },
        [messages.copied, messages.copyManually]
    );

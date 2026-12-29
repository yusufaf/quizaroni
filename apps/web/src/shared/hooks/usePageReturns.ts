import { useEffect, useState } from 'react';

// Goes up each time the page is shown again. Cards come due with time, so a
// tab left open overnight has to count them again.
export function usePageReturns(): number {
    const [returns, setReturns] = useState(0);
    useEffect(() => {
        const onVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                setReturns((n) => n + 1);
            }
        };
        document.addEventListener('visibilitychange', onVisibilityChange);
        return () =>
            document.removeEventListener(
                'visibilitychange',
                onVisibilityChange
            );
    }, []);
    return returns;
}

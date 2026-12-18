import type { HtmlTagDescriptor, Plugin } from 'vite-plus';
import { UMAMI_BEFORE_SEND } from './redact';

/**
 * The Umami <script> tag for this build's env, or null when analytics is off.
 * The hosted image sets the VITE_UMAMI_* values in
 * .github/workflows/hosted-image.yml; the stock build leaves them unset, so
 * its index.html has no tag. Its data-before-send hook is stubbed by
 * umamiHookStubTag and installed by installRedaction.ts. data-performance
 * turns on Web Vitals (Umami 3.1+), sent to the same /api/e through the same
 * hook.
 */
export function umamiScriptTag(
    env: Record<string, string | undefined>
): HtmlTagDescriptor | null {
    const id = env.VITE_UMAMI_WEBSITE_ID || undefined;
    const src = env.VITE_UMAMI_SRC || undefined;
    const hostUrl = env.VITE_UMAMI_HOST_URL || undefined;
    if (!id && !src) return null;
    // Half-configured analytics would otherwise just silently record nothing.
    if (!id)
        throw new Error(
            'VITE_UMAMI_SRC is set but VITE_UMAMI_WEBSITE_ID is not'
        );
    if (!src)
        throw new Error(
            'VITE_UMAMI_WEBSITE_ID is set but VITE_UMAMI_SRC is not'
        );
    return {
        tag: 'script',
        injectTo: 'head',
        attrs: {
            defer: true,
            src,
            // Vite renders an undefined attr as "undefined", so leave it out.
            ...(hostUrl ? { 'data-host-url': hostUrl } : {}),
            'data-website-id': id,
            'data-before-send': UMAMI_BEFORE_SEND,
            // The tracker compares to the string "true"; a boolean renders as
            // a bare attribute, which reads as off.
            'data-performance': 'true',
        },
    };
}

/**
 * Sets the before-send hook to cancel every send until the app entry replaces
 * it. The tracker sends the raw URL when the hook is missing, so a page whose
 * app failed to load would otherwise leak tokens in it (#484). Inline scripts
 * run at parse time, before the deferred tracker.
 */
export const umamiHookStubTag: HtmlTagDescriptor = {
    tag: 'script',
    injectTo: 'head',
    children: `window[${JSON.stringify(UMAMI_BEFORE_SEND)}]=function(){return false};`,
};

/** Adds the Umami tag to index.html when this build's env configures it. */
export function umamiPlugin(): Plugin {
    let tag: HtmlTagDescriptor | null = null;
    return {
        name: 'quizaroni:umami',
        // Builds only: dev and vitest never load the tag, and a half-set env
        // can't break them.
        apply: 'build',
        configResolved(config) {
            tag = umamiScriptTag(config.env);
        },
        transformIndexHtml: () => (tag ? [umamiHookStubTag, tag] : []),
    };
}

import { UMAMI_BEFORE_SEND, umamiBeforeSend } from './redact';

(window as unknown as Record<string, unknown>)[UMAMI_BEFORE_SEND] =
    umamiBeforeSend;

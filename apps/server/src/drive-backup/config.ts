import type { SocialConfig, SocialProviderConfig } from '../auth/social-config';
import { ConfigError } from '../config';

/** The Google client to back up with, or undefined while the feature is off. */
export function driveBackupClient(
    enabled: boolean,
    social: SocialConfig
): SocialProviderConfig | undefined {
    if (!enabled) return undefined;
    if (!social.google) {
        throw new ConfigError(
            'QZ_DRIVE_BACKUP needs QZ_GOOGLE_CLIENT_ID and QZ_GOOGLE_CLIENT_SECRET'
        );
    }
    return social.google;
}

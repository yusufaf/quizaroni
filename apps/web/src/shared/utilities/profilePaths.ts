import { QUERY_PARAMS } from 'shared/constants';

export const PUBLIC_PROFILE_TAB = 'PublicProfile';

export const PUBLIC_PROFILE_SETTINGS = `/settings?${QUERY_PARAMS.PROFILE_TAB}=${PUBLIC_PROFILE_TAB}`;

export const profilePath = (username: string) =>
    `/u/${encodeURIComponent(username)}`;

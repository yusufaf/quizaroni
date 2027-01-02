import { Typography } from '@mui/material/';
import { SyntheticEvent, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import AccountTab from './AccountTab';
import AccessibilityTab from './AccessibilityTab';
import CustomizationTab from './CustomizationTab';
import JsonSettingsTab from './JsonSettingsTab';
import AchievementsTab from './AchievementsTab';
import ProfileCard from './ProfileCard';
import PublicProfileTab from './PublicProfileTab';
import AISettingsTab from './AISettingsTab';
import {
    ProfileContainer,
    ProfilePage,
    ProfilePaper,
    ProfileTab,
    ProfileTabs,
} from './ProfileStyles';
import { useGetUser } from 'state/api/usersAPI';
import { DEFAULT_USER_RESPONSE, QUERY_PARAMS } from 'shared/constants';
import useBrowserTitle from 'hooks/useBrowserTitle';
import { useTranslation } from 'react-i18next';
import { PUBLIC_PROFILE_TAB } from 'shared/utilities/profilePaths';
import { useAIChatEnabled } from 'state/api/aiAPI';
import { useOwnPublicProfile } from 'state/api/publicProfileAPI';

const TABS = {
    CUSTOMIZATION: 'Customization',
    ACHIEVEMENTS: 'Achievements',
    ACCESSIBILITY: 'Accessibility',
    ACCOUNT: 'Account',
    JSON: 'JSON',
    PUBLIC_PROFILE: PUBLIC_PROFILE_TAB,
    AI: 'AI',
};

// Two tabs the server can switch off. Undefined while it hasn't said yet.
const tabsFor = (
    aiEnabled: boolean | undefined,
    profilesEnabled: boolean | undefined
) =>
    new Set<string>(
        Object.values(TABS).filter((tab) => {
            if (tab === TABS.AI) return aiEnabled === true;
            if (tab === TABS.PUBLIC_PROFILE) return profilesEnabled === true;
            return true;
        })
    );

type Props = {};

const Profile = (props: Props) => {
    const { t } = useTranslation(['common', 'publicProfile']);
    const {
        data: {
            user: userData = DEFAULT_USER_RESPONSE.user,
        } = DEFAULT_USER_RESPONSE,
    } = useGetUser();

    useBrowserTitle(t('pageTitles.settings'));
    const aiEnabled = useAIChatEnabled();
    const ownProfile = useOwnPublicProfile();
    // If it can't be loaded the tab is there to say so.
    const profilesEnabled = ownProfile.data
        ? ownProfile.data.availability !== 'server_off'
        : ownProfile.isError || undefined;
    const validTabs = tabsFor(aiEnabled, profilesEnabled);

    const [searchParams, setSearchParams] = useSearchParams();
    const urlTab = searchParams.get(QUERY_PARAMS.PROFILE_TAB);
    const selectedProfileTab =
        urlTab && validTabs.has(urlTab) ? urlTab : TABS.CUSTOMIZATION;

    // Backfill URL param on first load so the tab is reflected in the URL.
    // Waits for what the server allows, so a fresh load of ?tab=AI keeps its
    // tab.
    useEffect(() => {
        if (aiEnabled === undefined || profilesEnabled === undefined) return;
        if (!urlTab || !validTabs.has(urlTab)) {
            setSearchParams(
                (prev) => {
                    const next = new URLSearchParams(prev);
                    next.set(QUERY_PARAMS.PROFILE_TAB, TABS.CUSTOMIZATION);
                    return next;
                },
                { replace: true }
            );
        }
    }, [aiEnabled, profilesEnabled]);

    const onTabChange = (_e: SyntheticEvent, newTab: string) => {
        setSearchParams(
            (prev) => {
                const next = new URLSearchParams(prev);
                next.set(QUERY_PARAMS.PROFILE_TAB, newTab);
                return next;
            },
            { replace: true }
        );
    };

    return (
        <>
            <ProfilePage>
                <Typography
                    variant="h4"
                    component="h1"
                    sx={{ gridArea: 'title' }}
                >
                    {t('pageTitles.settings')}
                </Typography>
                <ProfileCard userData={userData} />
                <ProfilePaper elevation={6}>
                    <ProfileContainer>
                        <ProfileTabs
                            value={selectedProfileTab}
                            onChange={onTabChange}
                            variant="scrollable"
                            aria-label={t('pageTitles.settings')}
                        >
                            <ProfileTab
                                label={t('profile.customization')}
                                value={TABS.CUSTOMIZATION}
                            />
                            <ProfileTab
                                label={t('profile.achievements')}
                                value={TABS.ACHIEVEMENTS}
                            />
                            <ProfileTab
                                label={t('profile.accessibility')}
                                value={TABS.ACCESSIBILITY}
                            />
                            <ProfileTab
                                label={t('profile.account')}
                                value={TABS.ACCOUNT}
                            />
                            {profilesEnabled === true && (
                                <ProfileTab
                                    label={t('publicProfile:settings.tab')}
                                    value={TABS.PUBLIC_PROFILE}
                                />
                            )}
                            {aiEnabled === true && (
                                <ProfileTab
                                    label="AI Settings"
                                    value={TABS.AI}
                                />
                            )}
                            <ProfileTab
                                label={t('profile.json')}
                                value={TABS.JSON}
                            />
                        </ProfileTabs>
                        {selectedProfileTab === TABS.CUSTOMIZATION && (
                            <CustomizationTab userData={userData} />
                        )}
                        {selectedProfileTab === TABS.ACHIEVEMENTS && (
                            <AchievementsTab />
                        )}
                        {selectedProfileTab === TABS.ACCESSIBILITY && (
                            <AccessibilityTab userData={userData} />
                        )}
                        {selectedProfileTab === TABS.ACCOUNT && (
                            <AccountTab userData={userData} />
                        )}
                        {selectedProfileTab === TABS.PUBLIC_PROFILE && (
                            <PublicProfileTab userData={userData} />
                        )}
                        {selectedProfileTab === TABS.AI && (
                            <AISettingsTab userData={userData} />
                        )}
                        {selectedProfileTab === TABS.JSON && (
                            <JsonSettingsTab userData={userData} />
                        )}
                    </ProfileContainer>
                </ProfilePaper>
            </ProfilePage>
        </>
    );
};

export default Profile;

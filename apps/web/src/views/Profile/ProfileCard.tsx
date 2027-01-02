import { AddPhotoAlternate as AddPhotoIcon } from '@mui/icons-material';
import { Skeleton, Tooltip, Typography } from '@mui/material/';
import { lazy, Suspense, useState } from 'react';
import {
    ChangePictureBadge,
    ProfilePicture,
    ProfilePictureButton,
    ProfilePictureImage,
    StyledProfileCard,
    UserInfoContainer,
    UserInfoHeading,
    UsernameContainer,
} from './ProfileStyles';
// Lazy-loaded so DiceBear (avatar generation) only downloads when the user
// opens the avatar dialog, not on every Settings page view.
const ProfilePictureDialog = lazy(() => import('./ProfilePictureDialog'));
import { useGetAllStudysets } from 'state/api/studysetsAPI';
import { User } from 'shared/types';
import { formatDateUsingPreferred } from 'utilities/general';
import { getUserInitial } from 'utilities/userInitial';
import { DATE_FORMATS, TIME_FORMATS } from 'shared/constants';
import { useTranslation } from 'react-i18next';

type Props = {
    userData: User;
};

const ProfileCard = ({ userData }: Props) => {
    const { t } = useTranslation(['common', 'profile']);
    const [dialogOpen, setDialogOpen] = useState(false);
    const { data: studysetsResponse, isLoading: isGetAllStudysetsLoading } =
        useGetAllStudysets();
    const studysets = studysetsResponse?.studysets ?? [];

    const totalCards = studysets.reduce(
        (sum, set) => sum + (set.cards?.length ?? 0),
        0
    );
    const labelsCount = userData.labels?.length ?? 0;

    const handleOpenDialog = () => setDialogOpen(true);
    const handleCloseDialog = () => setDialogOpen(false);

    const avatarSrc = userData.metadata.avatar?.value;
    const hasAvatar = !!avatarSrc;
    const initial = getUserInitial(userData);

    return (
        <>
            <StyledProfileCard elevation={6}>
                <Tooltip title={t('profile:profilePictureDialog.change')}>
                    <ProfilePictureButton
                        aria-label={t('profile:profilePictureDialog.change')}
                        onClick={handleOpenDialog}
                    >
                        <ProfilePicture>
                            {isGetAllStudysetsLoading ? (
                                <Skeleton
                                    component="span"
                                    variant="circular"
                                    width="100%"
                                    height="100%"
                                />
                            ) : hasAvatar ? (
                                <ProfilePictureImage src={avatarSrc} alt="" />
                            ) : (
                                <Typography
                                    component="span"
                                    sx={{
                                        color: '#fff',
                                        fontSize: {
                                            xs: '1.5rem',
                                            md: '3rem',
                                        },
                                    }}
                                >
                                    {initial}
                                </Typography>
                            )}
                        </ProfilePicture>
                        <ChangePictureBadge>
                            <AddPhotoIcon />
                        </ChangePictureBadge>
                    </ProfilePictureButton>
                </Tooltip>
                {isGetAllStudysetsLoading ? (
                    <>
                        {[1, 2, 3, 4, 5].map((i) => (
                            <UserInfoContainer key={i}>
                                <Skeleton width="60%" />
                                <Skeleton width="40%" />
                            </UserInfoContainer>
                        ))}
                    </>
                ) : (
                    <>
                        <UsernameContainer
                            sx={
                                userData.username
                                    ? undefined
                                    : { display: { xs: 'none', md: 'flex' } }
                            }
                        >
                            <UserInfoHeading
                                sx={{ display: { xs: 'none', md: 'block' } }}
                            >
                                {t('profile.username')}
                            </UserInfoHeading>
                            <Typography>
                                {userData.username || 'N/A'}
                            </Typography>
                        </UsernameContainer>
                        <UserInfoContainer>
                            <UserInfoHeading>
                                {t('profile.studySetsCreated')}
                            </UserInfoHeading>
                            <Typography>{studysets.length}</Typography>
                        </UserInfoContainer>
                        <UserInfoContainer>
                            <UserInfoHeading>
                                {t('profile.totalCards')}
                            </UserInfoHeading>
                            <Typography>{totalCards}</Typography>
                        </UserInfoContainer>
                        <UserInfoContainer>
                            <UserInfoHeading>
                                {t('profile.labelsCreated')}
                            </UserInfoHeading>
                            <Typography>{labelsCount}</Typography>
                        </UserInfoContainer>
                        <UserInfoContainer>
                            <UserInfoHeading>
                                {t('profile.accountCreated')}
                            </UserInfoHeading>
                            <Typography>
                                {formatDateUsingPreferred(
                                    userData.createdAt,
                                    userData.metadata.preferredDateFormat ??
                                        DATE_FORMATS.MDY,
                                    userData.metadata.preferredTimeFormat ??
                                        TIME_FORMATS.TWELVE_HOUR,
                                    userData.metadata.showSeconds ?? false
                                )}
                            </Typography>
                        </UserInfoContainer>
                    </>
                )}
            </StyledProfileCard>
            {dialogOpen && (
                <Suspense fallback={null}>
                    <ProfilePictureDialog
                        open={dialogOpen}
                        onClose={handleCloseDialog}
                        userData={userData}
                    />
                </Suspense>
            )}
        </>
    );
};

export default ProfileCard;

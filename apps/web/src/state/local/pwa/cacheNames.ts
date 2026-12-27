// The service worker's cache for self-host card files and avatars, which
// sign-out clears.
export const FILES_CACHE_NAME = 'quizaroni-card-files';

// Its predecessor, which never asked the server again. It can hold photos from
// before clean-photos removed their location, so it's deleted.
export const OLD_FILES_CACHE_NAME = 'quizaroni-files';

import { createContext, useContext } from 'react';

// True while a logged-out visitor studies a public set. Nothing they do is
// saved, and nothing may ask for an account.
export const GuestStudyContext = createContext(false);

export const useGuestStudy = (): boolean => useContext(GuestStudyContext);

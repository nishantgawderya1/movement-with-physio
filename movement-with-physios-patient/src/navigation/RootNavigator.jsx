import React from 'react';
import AuthNavigator from './AuthNavigator';
import MainNavigator from './MainNavigator';
import { usePatient } from '../context/PatientContext';
import { PATIENT_ROUTES } from '../constants/routes';

// AppNavigator only receives a user after accountPolicy validates the API response.
export default function RootNavigator({ signedIn }) {
  const { isOnboardingComplete } = usePatient();
  if (!signedIn) return <AuthNavigator />;
  if (!isOnboardingComplete) {
    return <AuthNavigator key="onboarding" initialRouteName={PATIENT_ROUTES.PERSONAL_INFO} />;
  }
  return <MainNavigator />;
}

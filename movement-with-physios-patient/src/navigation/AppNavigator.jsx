import React, { useEffect } from 'react';
import { BackHandler } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { PatientProvider } from '../context/PatientContext';
import RootNavigator from './RootNavigator';
import { navigationRef } from '../lib/navigationRef';

/**
 * Root navigation wrapper.
 *
 * Responsibilities:
 *  1. Wraps the app in PatientProvider (session-specific profile and onboarding state).
 *  2. Provides the NavigationContainer (and exposes a ref for BackHandler).
 *  3. Handles Android hardware back button:
 *     - If there is a screen to go back to → goBack() and consume the event.
 *     - If we are at the root (e.g. Home tab) → let the system handle it
 *       (Android default: minimise / exit).
 */
export default function AppNavigator({ user }) {
  useEffect(function () {
    var sub = BackHandler.addEventListener('hardwareBackPress', function () {
      var nav = navigationRef.current;
      if (nav && nav.canGoBack()) {
        nav.goBack();
        return true; // event consumed — do not exit
      }
      return false; // let system handle (exit / minimise)
    });

    return function () { sub.remove(); };
  }, []);

  return (
    <PatientProvider user={user}>
      <NavigationContainer ref={navigationRef}>
        <RootNavigator signedIn={!!user} />
      </NavigationContainer>
    </PatientProvider>
  );
}

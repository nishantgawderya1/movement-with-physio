import React, { useEffect } from 'react';
import { BackHandler } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import AuthNavigator from './AuthNavigator';
import AppStack from './AppStack';
import IncomingInstantCallModal from '../components/notifications/IncomingInstantCallModal';
import { navigationRef } from '../lib/navigationRef';

// Only ClerkTokenBridge can supply a verified therapist.
const AppNavigator = ({ user }) => {
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const nav = navigationRef.current;
      if (nav && nav.canGoBack()) {
        nav.goBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, []);

  return (
    <NavigationContainer ref={navigationRef}>
      {user ? (
        <>
          <AppStack />
          <IncomingInstantCallModal navigation={navigationRef} />
        </>
      ) : (
        <AuthNavigator />
      )}
    </NavigationContainer>
  );
};

export default AppNavigator;

import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { useAuth, useClerk } from '@clerk/clerk-expo';
import { accountState, appRole } from './accountPolicy';
import { tokenProvider } from './tokenProvider';
import { apiClient } from './apiClient';
import { chatSocket } from './chatSocket';
import { videoSocket } from './videoSocket';
import { hardSignOut } from './sessionReset';
import { registerPushToken } from '../services/notificationService';
import { colors } from '../constants/colors';
import PersonalInfoScreen from '../screens/auth/PersonalInfoScreen';
import PendingVerificationDashboard from '../screens/dashboard/PendingVerificationDashboard';
// Remount the entire application for a change of account OR Clerk session.
// No stale profile, screen history or navigation event can grant access.
export default function ClerkTokenBridge({ children }) {
  const { isLoaded, isSignedIn, userId, sessionId } = useAuth();
  if (!isLoaded) return <Loading />;
  if (!isSignedIn) return children(null);
  return (
    <AccountGate key={userId + '/' + sessionId} userId={userId}>
      {children}
    </AccountGate>
  );
}

function Loading() {
  return <View style={styles.page}><ActivityIndicator color={colors.primary} /></View>;
}

function AccountGate({ userId, children }) {
  const { getToken } = useAuth();
  const { signOut } = useClerk();
  const [attempt, setAttempt] = useState(0);
  const [account, setAccount] = useState({ state: 'loading' });

  useEffect(() => {
    tokenProvider.setTokenFetcher(() => getToken());
    return () => tokenProvider.setTokenFetcher(null);
  }, [getToken]);

  useEffect(() => {
    let active = true;
    const timeout = setTimeout(() => {
      active = false;
      setAccount({ state: 'error' });
    }, 15000);

    async function provision() {
      // Clerk may report signed in shortly before the first token is ready.
      for (let i = 0; active && i < 15; i++) {
        if (await tokenProvider.getToken()) break;
        await new Promise(resolve => setTimeout(resolve, 200));
      }
      if (!active) return;
      const response = await apiClient.post('/auth/me/init', { role: appRole });
      if (!active) return;
      clearTimeout(timeout);
      const state = accountState(response, userId);
      if (state !== 'ready') {
        setAccount({ state });
        return;
      }
      const user = response.data.user;
      tokenProvider.setMyUserId(user._id);
      setAccount({ state, user });
      chatSocket.connect().catch(() => {});
      registerPushToken(() => active).catch(() => {});
    }

    provision().catch(() => {
      clearTimeout(timeout);
      if (active) setAccount({ state: 'error' });
    });
    return () => {
      active = false;
      clearTimeout(timeout);
      tokenProvider.setMyUserId(null);
      chatSocket.disconnect();
      videoSocket.disconnect();
    };
  }, [userId, attempt]);

  function retry() {
    setAccount({ state: 'loading' });
    setAttempt(value => value + 1);
  }

  async function leave() {
    try {
      await hardSignOut(signOut);
    } catch {
      Alert.alert('Could not sign out', 'Check your connection and try again.');
    }
  }

  if (account.state === 'loading') return <Loading />;
  if (account.state === 'ready') return children(account.user);
  if (account.state === 'enroll') return <PersonalInfoScreen onSaved={retry} onSignOut={leave} />;
  if (account.state === 'pending') return <PendingVerificationDashboard onRefresh={retry} onSignOut={leave} />;
  const conflict = account.state === 'conflict';
  return (
    <View style={styles.page}>
      <Text style={styles.title} accessibilityRole="header">
        {conflict ? 'Account unavailable' : 'Could not check your account'}
      </Text>
      <Text style={styles.detail}>
        {conflict
          ? 'This account cannot access the ' + appRole + ' app. Sign out and use the correct app or a different email.'
          : 'Check your connection and try again. Your account must be confirmed before you can continue.'}
      </Text>
      {!conflict && <Pressable accessibilityRole="button" onPress={retry}><Text style={styles.action}>Try again</Text></Pressable>}
      <Pressable accessibilityRole="button" onPress={leave}><Text style={styles.action}>Sign out</Text></Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 28, backgroundColor: colors.background },
  title: { color: colors.textDark, fontSize: 23, fontWeight: '600', textAlign: 'center' },
  detail: { color: colors.textMedium, fontSize: 16, lineHeight: 24, textAlign: 'center', marginVertical: 16 },
  action: { fontSize: 16, padding: 14, fontWeight: '600', color: colors.primaryDark || colors.primary },
});

import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { colors } from '../../constants/colors';
import { fontFamilies } from '../../constants/fonts';

export default function PendingVerificationDashboard({ onRefresh, onSignOut }) {
  return (
    <View style={styles.page}>
      <Text style={styles.title} accessibilityRole="header">Therapist verification</Text>
      <Text style={styles.description}>
        Your profile is saved. Contact your administrator for credential review.
        Your dashboard will be available after approval.
      </Text>
      <Pressable onPress={onRefresh} accessibilityRole="button" style={styles.primary}>
        <Text style={styles.primaryLabel}>Check approval status</Text>
      </Pressable>
      <Pressable onPress={onSignOut} accessibilityRole="button">
        <Text style={styles.secondary}>Sign out</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'center', padding: 28, backgroundColor: colors.background },
  title: { fontFamily: fontFamilies.instrumentSerif, fontSize: 34, color: colors.textDark },
  description: { fontFamily: fontFamilies.dmSans.regular, fontSize: 16, lineHeight: 24,
    color: colors.textMedium, marginTop: 12, marginBottom: 32 },
  primary: { backgroundColor: colors.primary, padding: 16, borderRadius: 12 },
  primaryLabel: { fontFamily: fontFamilies.dmSans.semibold, fontSize: 16, color: colors.white, textAlign: 'center' },
  secondary: { fontFamily: fontFamilies.dmSans.semibold, color: colors.primary,
    textAlign: 'center', fontSize: 16, padding: 16, marginTop: 8 },
});

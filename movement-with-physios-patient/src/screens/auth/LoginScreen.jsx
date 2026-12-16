import React from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../constants/colors';
import { fonts } from '../../constants/fonts';
import { PATIENT_ROUTES } from '../../constants/routes';

const FEATURES = [
  { icon: 'calendar-outline', title: 'Find a time that works',
    subtitle: 'Book a video call or request a home visit.' },
  { icon: 'chatbubbles-outline', title: 'Talk to your therapist',
    subtitle: 'Send questions between appointments.' },
  { icon: 'list-outline', title: 'Follow your exercise plan',
    subtitle: 'Review your sets and record completed plans.' },
];

export default function LoginScreen({ navigation }) {
  function handleStartRecovery() {
    // New user → sign up via Clerk, then onboarding flow
    navigation.navigate(PATIENT_ROUTES.CLERK_AUTH, { mode: 'signup' });
  }

  function handleLogin() {
    // Existing user → sign in via Clerk, then straight to dashboard
    navigation.navigate(PATIENT_ROUTES.CLERK_AUTH, { mode: 'signin' });
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Hero heading */}
        <View style={styles.heroSection}>
          <Text style={styles.heading}>Patient sign-in</Text>
          <Text style={styles.subtitle}>
            Use the email you registered as a patient.
          </Text>
        </View>

        {/* Feature rows */}
        <View style={styles.featuresSection}>
          {FEATURES.map(function (feature) {
            return (
              <View key={feature.icon} style={styles.featureRow}>
                <View style={styles.iconCircle}>
                  <Ionicons name={feature.icon} size={22} color={colors.primary} />
                </View>
                <View style={styles.featureText}>
                  <Text style={styles.featureTitle}>{feature.title}</Text>
                  <Text style={styles.featureSubtitle}>{feature.subtitle}</Text>
                </View>
              </View>
            );
          })}
        </View>
      </ScrollView>

      {/* CTAs — pinned outside scroll */}
      <View style={styles.ctaSection}>
        <Pressable onPress={handleLogin} style={styles.primaryBtn}>
          <Text style={styles.primaryBtnText}>Sign in as a patient</Text>
        </Pressable>
        <Pressable onPress={handleStartRecovery} style={styles.outlineBtn}>
          <Text style={styles.outlineBtnText}>Create a patient account</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    paddingHorizontal: 24,
    paddingTop: 40,
    paddingBottom: 24,
  },
  heroSection: {
    alignItems: 'center',
    marginBottom: 40,
  },
  heading: {
    fontFamily: fonts.heading.regular,
    fontSize: fonts.xxxl,
    lineHeight: fonts.xxxl * 1.35,
    color: colors.textDark,
    textAlign: 'center',
    marginBottom: 12,
  },
  subtitle: {
    fontSize: fonts.sm,
    color: colors.textMedium,
    textAlign: 'center',
    lineHeight: fonts.sm * 1.6,
  },
  featuresSection: {
    marginBottom: 16,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 24,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  featureText: {
    flex: 1,
  },
  featureTitle: {
    fontSize: fonts.md,
    fontWeight: fonts.semibold,
    color: colors.textDark,
    marginBottom: 2,
  },
  featureSubtitle: {
    fontSize: fonts.sm,
    color: colors.textMedium,
    lineHeight: fonts.sm * 1.5,
  },
  ctaSection: {
    paddingHorizontal: 24,
    paddingBottom: 16,
    backgroundColor: colors.background,
  },
  primaryBtn: {
    backgroundColor: colors.primaryDark,
    borderRadius: 12,
    height: 52,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  primaryBtnText: {
    color: colors.textOnPrimary,
    fontSize: fonts.md,
    fontWeight: fonts.semibold,
  },
  outlineBtn: {
    backgroundColor: colors.primaryLight,
    borderRadius: 12,
    height: 52,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: colors.primaryDark,
  },
  outlineBtnText: {
    color: colors.primaryDark,
    fontSize: fonts.md,
    fontWeight: fonts.semibold,
  },
});

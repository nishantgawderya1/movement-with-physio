import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  SafeAreaView,
  ScrollView,
} from 'react-native';
import { colors } from '../../constants/colors';
import { Ionicons } from '@expo/vector-icons';
import { fonts, fontFamilies } from '../../constants/fonts';

const FEATURES = [
  { id: 'sessions', icon: 'calendar-outline', title: 'Schedule sessions',
    description: 'Offer appointments and set your weekly hours.' },
  { id: 'video', icon: 'videocam-outline', title: 'Meet your patients',
    description: 'Join consultations and follow up in Messages.' },
  { id: 'plans', icon: 'list-outline', title: 'Assign exercises',
    description: 'Choose sets and repetitions, then review completed plans.' },
];

// ── Feature Card Component ───────────────────────────────────────────────────
const FeatureCard = ({ icon, title, description }) => (
  <View style={styles.featureCard}>
    <Ionicons name={icon} size={24} color={colors.primary} />
    <View style={styles.featureText}>
      <Text style={styles.featureTitle}>{title}</Text>
      <Text style={styles.featureDesc}>{description}</Text>
    </View>
  </View>
);

// ── Main Screen ──────────────────────────────────────────────────────────────
const LoginScreen = ({ navigation }) => {
  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >

        {/* ── Heading ──────────────────────────────────────────────── */}
        <Text style={styles.heading}>Therapist sign-in</Text>

        {/* ── Subtitle ─────────────────────────────────────────────── */}
        <Text style={styles.subtitle}>
          Use your therapist email. New profiles need administrator approval before you can see patients.
        </Text>

        {/* ── Feature Cards ────────────────────────────────────────── */}
        <View style={styles.featuresWrapper}>
          {FEATURES.map((f) => (
            <FeatureCard
              key={f.id}
              icon={f.icon}
              title={f.title}
              description={f.description}
            />
          ))}
        </View>

        {/* ── CTA Buttons ──────────────────────────────────────────── */}
        <View style={styles.buttonsWrapper}>

          <TouchableOpacity
            style={styles.buttonPrimary}
            activeOpacity={0.85}
            onPress={() => navigation.navigate('ClerkAuth', { mode: 'signin' })}
          >
            <Text style={styles.buttonPrimaryText}>Sign in as a therapist</Text>
          </TouchableOpacity>

          {/* Outline: Login */}
          <TouchableOpacity
            style={styles.buttonOutline}
            activeOpacity={0.85}
            onPress={() => navigation.navigate('ClerkAuth', { mode: 'signup' })}
          >
            <Text style={styles.buttonOutlineText}>Create a therapist account</Text>
          </TouchableOpacity>

        </View>

      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,   // Figma: #F7FAFC
  },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: 24,                 // Figma: 24px horizontal padding
    paddingTop: 48,
    paddingBottom: 40,
    alignItems: 'center',
  },

  // ── Heading ─────────────────────────────────────────────────────────────
  heading: {
    fontSize: fonts.xxxl,                  // Figma: large bold heading
    fontFamily: fontFamilies.instrumentSerif,
    color: colors.textDark,
    textAlign: 'center',
    marginBottom: 14,
  },

  // ── Subtitle ────────────────────────────────────────────────────────────
  subtitle: {
    fontSize: fonts.sm,
    fontWeight: fonts.regular,
    color: colors.textMedium,              // Figma: gray subtitle
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 32,
  },

  // ── Feature Cards ───────────────────────────────────────────────────────
  featuresWrapper: {
    width: '100%',
    gap: 12,                              // Figma: ~12px gap between cards
    marginBottom: 36,
  },
  featureCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.cardBorder,       // Figma: light gray border on cards
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 14,
  },
  featureIcon: {
    fontSize: 22,
    width: 32,
    textAlign: 'center',
  },
  featureText: {
    flex: 1,
  },
  featureTitle: {
    fontSize: fonts.md,
    fontWeight: fonts.semibold,
    color: colors.textDark,              // Figma: dark title in each card
    marginBottom: 2,
  },
  featureDesc: {
    fontSize: fonts.sm,
    fontWeight: fonts.regular,
    color: colors.textMedium,             // Figma: gray description
    lineHeight: 18,
  },

  // ── Buttons ─────────────────────────────────────────────────────────────
  buttonsWrapper: {
    width: '100%',
    gap: 12,
  },
  buttonPrimary: {
    width: '100%',
    height: 52,                          // Figma: pill button height
    backgroundColor: colors.buttonPrimary, // Figma: dark teal filled
    borderRadius: 30,                    // Figma: full pill shape
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonPrimaryText: {
    fontSize: fonts.md,
    fontWeight: fonts.bold,
    color: colors.buttonPrimaryText,    // White text on filled button
    letterSpacing: 0.3,
  },
  buttonOutline: {
    width: '100%',
    height: 52,
    backgroundColor: colors.white,
    borderRadius: 30,                    // Figma: full pill shape
    borderWidth: 1.5,
    borderColor: colors.buttonOutlineBorder, // Figma: teal border
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonOutlineText: {
    fontSize: fonts.md,
    fontWeight: fonts.semibold,
    color: colors.buttonOutlineText,    // Teal text on outline button
    letterSpacing: 0.3,
  },
});

export default LoginScreen;

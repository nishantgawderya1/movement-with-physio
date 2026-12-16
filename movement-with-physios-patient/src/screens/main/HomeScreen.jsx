import React, { useState, useCallback } from 'react';
import { ActivityIndicator, View, Text, ScrollView, Pressable, RefreshControl, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../constants/colors';
import { fonts } from '../../constants/fonts';
import { usePatient } from '../../context/PatientContext';
import { PATIENT_ROUTES } from '../../constants/routes';
import { apiClient } from '../../lib/apiClient';
import { hasStarted } from '../../lib/planSession';

export function PlanList({ navigation, history = false }) {
  const patient = usePatient();
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision(n => n + 1);

  useFocusEffect(useCallback(() => {
    let active = true;
    setLoading(true);
    apiClient.get('/assignments', { limit: 100 }).then(result => {
      if (!active) return;
      const valid = result.success && Array.isArray(result.data);
      setFailed(!valid);
      setPlans(valid ? result.data : []);
      setLoading(false);
    });
    return () => { active = false; };
  }, [revision]));

  const visible = plans.filter(plan => Boolean(plan.completedAt) === history);
  function openPlan(plan) {
    navigation.navigate(PATIENT_ROUTES.SESSION, { plan });
  }

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor={colors.primaryDark} />}
      >
        <View style={styles.row}>
          <Text style={styles.title} accessibilityRole="header">
            {history ? 'Your progress' : patient.name ? 'Hello, ' + patient.name.split(' ')[0] : 'Your recovery'}
          </Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Open profile" style={styles.avatar}
            onPress={() => navigation.navigate(PATIENT_ROUTES.PROFILE)}>
            <Text style={styles.initial}>{(patient.name || patient.email || 'P').charAt(0).toUpperCase()}</Text>
          </Pressable>
        </View>

        {!history && (
          <Pressable accessibilityRole="button" style={styles.booking} onPress={() =>
            navigation.navigate(PATIENT_ROUTES.BOOK_APPOINTMENT, {
              screen: PATIENT_ROUTES.BOOK_THERAPIST, initial: false,
            })}>
            <Ionicons name="calendar-outline" size={24} color={colors.primaryDark} />
            <View style={styles.grow}>
              <Text style={styles.action}>Book a session</Text>
              <Text style={styles.detail}>Video consultation or home visit</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.primaryDark} />
          </Pressable>
        )}

        <View style={styles.row}>
          <Text style={styles.heading}>{history ? 'Completed plans' : 'Your exercise plans'}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Refresh plans" onPress={refresh} style={styles.refresh}>
            <Ionicons name="refresh-outline" size={22} color={colors.primaryDark} />
          </Pressable>
        </View>
        {loading && !plans.length ? <ActivityIndicator color={colors.primaryDark} /> : failed ? (
          <Text style={styles.detail}>Could not load your plans. Tap refresh to try again.</Text>
        ) : !visible.length ? (
          <Text style={styles.detail}>
            {history ? 'Plans you mark complete will appear here.' : 'Your therapist can send you a plan after you book a session.'}
          </Text>
        ) : visible.map(plan => {
          const started = hasStarted(plan);
          return (
            <View key={plan._id} style={styles.plan}>
              <Text style={styles.planTitle}>{plan.exercises.map(ex => ex.name).join(' · ')}</Text>
              <Text style={styles.detail}>
                {plan.schedule.frequency} · {plan.schedule.timeOfDay} · {plan.schedule.duration}
              </Text>
              <Text style={styles.detail}>
                {history ? 'Completed ' + new Date(plan.completedAt).toLocaleDateString()
                  : 'Start date ' + new Date(plan.schedule.startDate).toLocaleDateString()}
              </Text>
              {history ? plan.exercises.map((exercise, index) => (
                <Text key={index} style={styles.detail}>
                  {exercise.name} · {exercise.sets || 1} sets{exercise.reps ? ' of ' + exercise.reps : ''}
                </Text>
              )) : (
                <Pressable accessibilityRole="button" disabled={!started} onPress={() => openPlan(plan)}
                  style={[styles.start, !started && styles.disabled]}>
                  <Text style={styles.startLabel}>{started ? 'Start session' : 'Starts on your scheduled date'}</Text>
                </Pressable>
              )}
            </View>
          );
        })}
        {!history && (
          <Pressable accessibilityRole="button" style={styles.history}
            onPress={() => navigation.navigate(PATIENT_ROUTES.PROGRESS)}>
            <Text style={styles.action}>View completed plans</Text>
            <Ionicons name="arrow-forward" size={20} color={colors.primaryDark} />
          </Pressable>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

export default function HomeScreen({ navigation }) {
  return <PlanList navigation={navigation} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  body: { padding: 22, paddingBottom: 110 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 12 },
  title: { flex: 1, fontFamily: fonts.heading.semibold, fontSize: 30, color: colors.textDark },
  heading: { flex: 1, fontFamily: fonts.heading.semibold, fontSize: 22, color: colors.textDark },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.primaryDark,
    alignItems: 'center', justifyContent: 'center' },
  initial: { color: colors.textOnPrimary, fontFamily: fonts.heading.semibold, fontSize: 19 },
  booking: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.primaryLight,
    borderRadius: 14, padding: 18, marginTop: 14, marginBottom: 30 },
  grow: { flex: 1 },
  detail: { fontFamily: fonts.body.regular, fontSize: 16, lineHeight: 24, color: colors.textMedium },
  action: { fontFamily: fonts.body.semibold, fontSize: 17, color: colors.primaryDark },
  refresh: { padding: 12 },
  plan: { gap: 6, borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 22, marginBottom: 22 },
  planTitle: { fontFamily: fonts.body.semibold, fontSize: 19, color: colors.textDark },
  start: { marginTop: 10, backgroundColor: colors.primaryDark, padding: 15, borderRadius: 12 },
  disabled: { backgroundColor: colors.textMedium },
  startLabel: { color: colors.textOnPrimary, fontFamily: fonts.body.semibold, fontSize: 16, textAlign: 'center' },
  history: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 18 },
});

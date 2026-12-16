import React, { useState } from 'react';
import { View, Text, ScrollView, Pressable, Alert, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../constants/colors';
import { fonts } from '../../constants/fonts';
import { nextSet } from '../../lib/planSession';
import { apiClient } from '../../lib/apiClient';

export default function SessionScreen({ navigation, route }) {
  const plan = route.params?.plan;
  const [position, setPosition] = useState({ index: 0, set: 1 });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const exercise = position && plan?.exercises?.[position.index];

  async function finish() {
    if (saving || position || !plan?._id) return;
    setSaving(true);
    setError('');
    const result = await apiClient.patch('/assignments/' + plan._id + '/complete', {});
    setSaving(false);
    if (!result.success || !result.data?.completedAt) {
      setError('Could not save your result. Check your connection and try again.');
      return;
    }
    navigation.goBack();
  }

  function confirmCompletion() {
    Alert.alert('Finish the whole plan?', 'This moves the plan to Progress and tells your therapist it is complete.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Mark complete', onPress: finish },
    ]);
  }

  return (
    <SafeAreaView style={styles.page}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable style={styles.back} onPress={() => navigation.goBack()} disabled={saving} accessibilityRole="button">
          <Ionicons name="arrow-back" size={21} color={colors.primaryDark} />
          <Text style={styles.link}>Your plans</Text>
        </Pressable>

        {exercise ? (
          <>
            <Text style={styles.title} accessibilityRole="header">{exercise.name}</Text>
            <Text style={styles.description}>
              Exercise {position.index + 1} of {plan.exercises.length} · Set {position.set} of {exercise.sets || 1}
            </Text>
            <View style={styles.target}>
              <Text style={styles.reps}>{exercise.reps ? exercise.reps + ' reps' : 'Follow your therapist’s instructions'}</Text>
              {!!exercise.instructions && <Text style={styles.notes}>{exercise.instructions}</Text>}
            </View>
            <Text style={styles.description}>Tap below when you finish this set and are ready to continue.</Text>
            <Pressable accessibilityRole="button" style={styles.button}
              onPress={() => setPosition(nextSet(plan.exercises, position.index, position.set))}>
              <Text style={styles.label}>Finish set {position.set}</Text>
            </Pressable>
          </>
        ) : position ? (
          <Text style={styles.description}>Reopen this plan from the home screen to start a session.</Text>
        ) : (
          <>
            <Text style={styles.title}>Session finished</Text>
            <Text style={styles.description}>
              {plan.schedule.frequency} · {plan.schedule.timeOfDay} · {plan.schedule.duration}
            </Text>
            <Text style={styles.description}>
              Keep this plan for the next session, or mark it complete if you’ve finished the full schedule.
            </Text>
            <Pressable accessibilityRole="button" style={styles.button} disabled={saving} onPress={() => navigation.goBack()}>
              <Text style={styles.label}>Keep plan and go home</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={styles.secondary} disabled={saving} onPress={confirmCompletion}>
              <Text style={styles.link}>{saving ? 'Saving…' : 'Mark whole plan complete'}</Text>
            </Pressable>
            {!!error && <Text accessibilityRole="alert" style={styles.description}>{error}</Text>}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: 24, paddingBottom: 36 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 18, marginBottom: 26 },
  link: { fontFamily: fonts.body.semibold, color: colors.primaryDark, fontSize: 17, textAlign: 'center' },
  title: { fontFamily: fonts.heading.semibold, fontSize: 32, lineHeight: 42, color: colors.textDark },
  description: { fontFamily: fonts.body.regular, fontSize: 17, lineHeight: 25, color: colors.textMedium, marginTop: 14 },
  target: { backgroundColor: colors.primaryLight, borderRadius: 16, marginTop: 32, marginBottom: 18, padding: 24 },
  reps: { fontFamily: fonts.heading.semibold, fontSize: 34, color: colors.primaryDark },
  notes: { fontFamily: fonts.body.medium, fontSize: 18, lineHeight: 27, color: colors.textDark, marginTop: 14 },
  button: { padding: 16, borderRadius: 12, backgroundColor: colors.primaryDark, marginTop: 26 },
  label: { fontFamily: fonts.body.semibold, fontSize: 17, color: colors.textOnPrimary, textAlign: 'center' },
  secondary: { paddingVertical: 16 },
});

import React, { useEffect, useState } from 'react'
import {
  AppRegistry,
  BackHandler,
  Modal,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
  requireNativeComponent,
} from 'react-native'

const Portal = requireNativeComponent('PracticePortal')
const steps = [
  [
    'Open both accounts',
    'Use the tabs at the top and tap Open patient demo and Open therapist demo. Both workspaces stay signed in on this phone.',
  ],
  [
    'Book a visit',
    'Request a home or clinic visit as the patient. Switch to Therapist, open the menu, and confirm the request in Appointments.',
  ],
  [
    'Try a video visit',
    'Join the confirmed video visit in both tabs. Choose the test feed for at least one side. A camera requires Android permission. Leave the call before starting an exercise.',
  ],
  [
    'Review a movement',
    'From Patients, assign one shoulder raise to Nishant. Open it as the patient and choose the camera or model sample. Save it, then check Practice history as the therapist.',
  ],
]

function Guide({ close }) {
  return (
    <Modal onRequestClose={close} animationType="slide">
      <ScrollView style={styles.guide} contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.title}>
          Test on this phone
        </Text>
        <Text style={styles.body}>
          This pilot uses fictional records only. It cannot reach a remote clinician. Its camera
          estimates are for testing, not medical decisions.
        </Text>
        {steps.map(([heading, text]) => (
          <View key={heading}>
            <Text style={styles.heading}>{heading}</Text>
            <Text style={styles.body}>{text}</Text>
          </View>
        ))}
        <Text style={styles.body}>
          Calls stay on this phone. No video is saved. Reopening keeps local records. Clear app
          storage to reset all pilot data.
        </Text>
        <Pressable accessibilityRole="button" style={styles.close} onPress={close}>
          <Text style={styles.closeText}>Back to pilot</Text>
        </Pressable>
      </ScrollView>
    </Modal>
  )
}

function MovementPilot() {
  const [workspace, setWorkspace] = useState('patient')
  const [help, setHelp] = useState(false)
  const [backPress, back] = useState(0)
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back((value) => value + 1)
      return true
    })
    return () => sub.remove()
  }, [])
  return (
    <View style={styles.page}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.bar}>
        {['patient', 'therapist'].map((role) => {
          const selected = role === workspace
          return (
            <Pressable
              key={role}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              style={[styles.tab, selected && styles.selected]}
              onPress={() => setWorkspace(role)}
            >
              <Text style={[styles.label, selected && styles.active]}>
                {role === 'patient' ? 'Patient' : 'Therapist'}
              </Text>
            </Pressable>
          )
        })}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Offline pilot guide"
          style={styles.tab}
          onPress={() => setHelp(true)}
        >
          <Text style={styles.help}>Pilot guide</Text>
        </Pressable>
      </View>
      <Portal style={styles.page} workspace={workspace} backPress={backPress} guideOpen={help} />
      {help && <Guide close={() => setHelp(false)} />}
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#F5F8F4' },
  bar: { flexDirection: 'row', backgroundColor: '#E1F2E9', padding: 4, gap: 2 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: 10 },
  selected: { backgroundColor: '#10594B' },
  label: { fontWeight: '700', color: '#15362F', fontSize: 15 },
  active: { color: 'white' },
  help: { fontWeight: '600', color: '#10594B', textDecorationLine: 'underline' },
  guide: { flex: 1, backgroundColor: '#F5F8F4' },
  content: { padding: 24, paddingTop: 48, paddingBottom: 64, gap: 20 },
  title: { fontSize: 28, fontWeight: '700', color: '#10594B' },
  heading: { fontSize: 19, fontWeight: '700', color: '#15362F', marginBottom: 5 },
  body: { fontSize: 16, lineHeight: 23, color: '#334F47' },
  close: { backgroundColor: '#10594B', alignItems: 'center', borderRadius: 12, padding: 16 },
  closeText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
})

AppRegistry.registerComponent('MovementPilot', () => MovementPilot)

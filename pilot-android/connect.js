import React, { useEffect, useState } from 'react'
import {
  ActivityIndicator,
  AppRegistry,
  BackHandler,
  Image,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
  requireNativeComponent,
} from 'react-native'

const Portal = requireNativeComponent('ConnectPortal')

// Native startup appears before the hosted theme loads.
const paper = '#faf7f0'
const ink = '#1c3432'
const accent = '#20564d'

function Connection({ retry }) {
  const [status, setStatus] = useState('loading')
  const [backPress, back] = useState(0)

  useEffect(() => {
    if (status !== 'loading') return
    // A hosted service can take time to wake. Keep accepting a late success while offering retry.
    const timer = setTimeout(() => setStatus('slow'), 20000)
    return () => clearTimeout(timer)
  }, [status])

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (status !== 'ready') return false
      back((value) => value + 1)
      return true
    })
    return () => subscription.remove()
  }, [status])

  const loading = status === 'loading'
  const slow = status === 'slow'
  return (
    <View style={styles.page}>
      <StatusBar barStyle="dark-content" />
      {status !== 'failed' && (
        <Portal
          style={styles.page}
          backPress={backPress}
          importantForAccessibility={status === 'ready' ? 'auto' : 'no-hide-descendants'}
          onConnectionChange={({ nativeEvent }) => setStatus(nativeEvent.ok ? 'ready' : 'failed')}
        />
      )}
      {status !== 'ready' && (
        <ScrollView style={styles.overlay} contentContainerStyle={styles.content}>
          <View style={styles.message}>
            <Image accessible={false} resizeMode="contain" source={{ uri: 'movement_mark' }} style={styles.mark} />
            <Text style={styles.brand}>Revive</Text>
            {loading ? (
              <View style={styles.row}>
                <ActivityIndicator color={accent} />
                <Text style={styles.body} accessibilityLiveRegion="polite">
                  Opening your workspaceâ€¦
                </Text>
              </View>
            ) : (
              <>
                <Text
                  style={styles.title}
                  accessibilityRole="header"
                  accessibilityLiveRegion="assertive"
                >
                  {slow ? 'Still connecting' : 'Couldnâ€™t connect'}
                </Text>
                <Text style={styles.body}>
                  {slow
                    ? 'The service is taking longer than usual. You can wait or try again.'
                    : 'Check your internet connection. If youâ€™re online, the service may be temporarily unavailable.'}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={retry}
                  style={({ pressed }) => [styles.button, pressed && styles.pressed]}
                >
                  <Text style={styles.action}>Try again</Text>
                </Pressable>
              </>
            )}
          </View>
        </ScrollView>
      )}
    </View>
  )
}

function MovementConnect() {
  const [attempt, retry] = useState(0)
  return <Connection key={attempt} retry={() => retry((value) => value + 1)} />
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: paper },
  overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: paper },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  message: { width: '100%', maxWidth: 420, alignItems: 'center' },
  mark: { width: 72, height: 72, marginBottom: 12 },
  brand: { fontSize: 34, fontFamily: 'serif', color: accent, marginBottom: 26, textAlign: 'center' },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  title: { fontSize: 26, fontFamily: 'serif', color: ink, marginBottom: 10, textAlign: 'center' },
  body: { fontSize: 17, lineHeight: 25, color: ink, textAlign: 'center', flexShrink: 1 },
  button: {
    minHeight: 52,
    minWidth: 136,
    marginTop: 24,
    borderRadius: 12,
    backgroundColor: accent,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
  },
  pressed: { backgroundColor: '#143e37' },
  action: { color: '#fffef9', fontSize: 17, fontWeight: '700' },
})

AppRegistry.registerComponent('MovementConnect', () => MovementConnect)

import React, { useEffect, useState } from 'react'
import {
  ActivityIndicator,
  AppRegistry,
  BackHandler,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
  requireNativeComponent,
} from 'react-native'

const Portal = requireNativeComponent('ConnectPortal')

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
            <Text style={styles.brand}>Movement Connect</Text>
            {loading ? (
              <View style={styles.row}>
                <ActivityIndicator color="#10594B" />
                <Text style={styles.body} accessibilityLiveRegion="polite">
                  Connecting…
                </Text>
              </View>
            ) : (
              <>
                <Text
                  style={styles.title}
                  accessibilityRole="header"
                  accessibilityLiveRegion="assertive"
                >
                  {slow ? 'Still connecting' : 'Couldn’t connect'}
                </Text>
                <Text style={styles.body}>
                  {slow
                    ? 'The service is taking longer than usual. You can wait or try again.'
                    : 'Check your internet connection. If you’re online, the service may be temporarily unavailable.'}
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
  page: { flex: 1, backgroundColor: '#FBFBF6' },
  overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: '#FBFBF6' },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  message: { width: '100%', maxWidth: 420 },
  brand: { fontSize: 17, color: '#10594B', fontWeight: '700', marginBottom: 24 },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  title: { fontSize: 30, fontFamily: 'serif', color: '#15362F', marginBottom: 10 },
  body: { fontSize: 17, lineHeight: 25, color: '#334F47' },
  button: {
    minHeight: 52,
    marginTop: 24,
    borderRadius: 12,
    backgroundColor: '#10594B',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
  },
  pressed: { backgroundColor: '#103F38' },
  action: { color: 'white', fontSize: 17, fontWeight: '700' },
})

AppRegistry.registerComponent('MovementConnect', () => MovementConnect)

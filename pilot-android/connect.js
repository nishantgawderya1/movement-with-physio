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
  useColorScheme,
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

  const dark = useColorScheme() === 'dark'
  const surface = {backgroundColor: dark ? '#222320' : '#faf8f4'}
  const ink = {color: dark ? '#f3f0e8' : '#292822'}
  const loading = status === 'loading'
  const slow = status === 'slow'
  return (
    <View style={[styles.page, surface]}>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
      {status !== 'failed' && (
        <Portal
          style={[styles.page, surface]}
          backPress={backPress}
          importantForAccessibility={status === 'ready' ? 'auto' : 'no-hide-descendants'}
          onConnectionChange={({ nativeEvent }) => setStatus(nativeEvent.ok ? 'ready' : 'failed')}
        />
      )}
      {status !== 'ready' && (
        <ScrollView style={[styles.overlay, surface]} contentContainerStyle={styles.content}>
          <View style={styles.message}>
            <Image accessible={false} resizeMode="contain" source={{ uri: 'movement_mark' }} style={styles.mark} />
            <Text style={[styles.brand, ink]}>Movement Connect</Text>
            {loading ? (
              <View style={styles.row}>
                <ActivityIndicator color={dark ? '#b5c4ff' : '#364fa2'} />
                <Text style={[styles.body, ink]} accessibilityLiveRegion="polite">
                  Opening your workspace…
                </Text>
              </View>
            ) : (
              <>
                <Text
                  style={[styles.title, ink]}
                  accessibilityRole="header"
                  accessibilityLiveRegion="assertive"
                >
                  {slow ? 'Still connecting' : 'Couldn’t connect'}
                </Text>
                <Text style={[styles.body, ink]}>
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
  page: { flex: 1, backgroundColor: '#FAF8F4' },
  overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: '#222320' },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  message: { width: '100%', maxWidth: 420, alignItems: 'center' },
  mark: { width: 72, height: 72, marginBottom: 12 },
  brand: { fontSize: 34, fontFamily: 'serif', color: '#E5EDFF', marginBottom: 26, textAlign: 'center' },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  title: { fontSize: 26, fontFamily: 'serif', color: '#FFFFFF', marginBottom: 10, textAlign: 'center' },
  body: { fontSize: 17, lineHeight: 25, color: '#E0E9FF', textAlign: 'center', flexShrink: 1 },
  button: {
    minHeight: 52,
    minWidth: 136,
    marginTop: 24,
    borderRadius: 12,
    backgroundColor: '#E5EDFF',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
  },
  pressed: { backgroundColor: '#C4D4FF' },
  action: { color: '#233C76', fontSize: 17, fontWeight: '700' },
})

AppRegistry.registerComponent('MovementConnect', () => MovementConnect)

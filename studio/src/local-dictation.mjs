export async function availableDictation(host, lang) {
  const Recognition = host.SpeechRecognition || host.webkitSpeechRecognition
  if (!host.isSecureContext || !Recognition?.available || !('processLocally' in Recognition.prototype)) return null
  try {
    const state = await Recognition.available({ langs: [lang], processLocally: true, quality: 'dictation' })
    return state === 'available' ? Recognition : null
  } catch {
    return null
  }
}

export function prepareDictation(Recognition, lang) {
  const recognition = new Recognition()
  recognition.processLocally = true
  if (recognition.processLocally !== true) throw new Error('On-device dictation is unavailable.')
  recognition.lang = lang
  recognition.continuous = false
  recognition.interimResults = false
  return recognition
}

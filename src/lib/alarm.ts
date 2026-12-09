import { uiText as __uiText } from './i18n'
import { sendRaw, sendRealtimeNow } from './ws'
import { useMachineStore } from '../store'

const CRITICAL_ALARMS = new Set([1, 2, 13, 16, 17])

export function alarmRequiresSoftReset(alarmCode: number | undefined) {
  return alarmCode != null && CRITICAL_ALARMS.has(alarmCode)
}

export function alarmClearActionTitle(alarmCode: number | undefined) {
  return alarmRequiresSoftReset(alarmCode)
    ? __uiText("lib.alarm.alarm_message.1", "Click to clear critical alarm (soft reset)")
    : __uiText("lib.alarm.alarm_message.2", "Click to clear alarm ($X)")
}

export function clearMachineAlarm(alarmCode: number | undefined) {
  if (alarmRequiresSoftReset(alarmCode)) {
    if (!confirm(__uiText("lib.alarm.notice.1", "This alarm requires a soft reset to clear. Continue?"))) return
    sendRealtimeNow(0x18)
    let attempts = 0
    const waitReset = setInterval(() => {
      attempts++
      const state = useMachineStore.getState()
      if (!state.controllerResetPending) {
        clearInterval(waitReset)
        sendRaw('$X')
        sendRealtimeNow(0x3F)
      } else if (attempts > 25) {
        clearInterval(waitReset)
      }
    }, 200)
    return
  }

  sendRaw('$X')
  sendRealtimeNow(0x3F)
}

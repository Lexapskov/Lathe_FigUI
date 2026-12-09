import { uiText as __uiText } from './i18n'
import { sendRaw, sendRealtimeNow } from './ws'
import { getBase } from './http'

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
    if (alarmCode === 17) {
      setTimeout(() => {
        fetch(`${getBase()}/command?commandText=%24Bye`).catch(() => {})
      }, 500)
    }
    return
  }

  sendRaw('$X')
}

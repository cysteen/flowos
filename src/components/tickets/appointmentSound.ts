import { ref } from 'vue';
import { message } from 'ant-design-vue';
import { useUserStore } from '@/stores/user';
interface VisibleReminder { no: string; id: string; at: string }
export const soundEnabled = ref(true);
export const soundBusy = ref(false);
export const reminderAudio = new Audio(`${import.meta.env.BASE_URL}audio/appointment-reminder-sweet.wav`);
reminderAudio.preload = 'auto';
export const soundKey = (item: VisibleReminder) => `appointment-sounded:${useUserStore().name}:${item.no}:${item.id}:${item.at}`;

export async function playReminderSound(items: VisibleReminder[] = []) {
  if (soundBusy.value) return;
  soundBusy.value = true;
  try {
    const play = async () => {
      const pending = items.filter(item => !localStorage.getItem(soundKey(item)));
      if (items.length && !pending.length) return;
      reminderAudio.currentTime = 0;
      await reminderAudio.play();
      pending.forEach(item => localStorage.setItem(soundKey(item), '1'));
    };
    if (navigator.locks) await navigator.locks.request('appointment-reminder-sound', play);
    else await play();
  } catch {
    soundEnabled.value = false;
    message.warning('声音未能播放，请点击“试听”重新开启，并检查浏览器及系统音量。');
  } finally { soundBusy.value = false; }
}

export async function enableSound() {
  soundEnabled.value = true;
  await playReminderSound();
  if (soundEnabled.value) message.success('试听已开始。若未听到声音，请检查标签页静音及系统音量。');
}

export function disableSound() {
  soundEnabled.value = false;
  reminderAudio.pause();
}


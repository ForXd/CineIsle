'use client';

import { type RefObject, useEffect, useState } from 'react';

// The Windows desktop installer opts in to a headset for this WebView profile.
export function useTelevisionAudio(toolbar: RefObject<HTMLFieldSetElement | null>) {
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!('cineIsleBluetoothAudio' in window)) return;
    const player = toolbar.current?.closest('.remote-player');
    const devices = navigator.mediaDevices;
    if (!player || !devices) return;
    let revision = 0;
    const route = async () => {
      const current = ++revision;
      const video = player.querySelector('video');
      if (!video) return;
      try {
        const outputs = (await devices.enumerateDevices()).filter(
          (device) =>
            device.kind === 'audiooutput' &&
            !['default', 'communications'].includes(device.deviceId) &&
            /bluetooth|蓝牙/i.test(device.label)
        );
        if (revision !== current || !video.isConnected) return;
        const headset = outputs.find((device) => device.deviceId === video.sinkId) ?? outputs[0];
        if (!headset) {
          setMessage('未找到蓝牙耳机，请检查 Windows 蓝牙连接');
          return;
        }
        if (video.sinkId !== headset.deviceId) await video.setSinkId(headset.deviceId);
        if (current === revision) setMessage('');
      } catch {
        if (current === revision) setMessage('蓝牙音频输出未就绪，请检查耳机连接');
      }
    };
    void route();
    player.addEventListener('loadedmetadata', route, true);
    devices.addEventListener('devicechange', route);
    return () => {
      revision++;
      player.removeEventListener('loadedmetadata', route, true);
      devices.removeEventListener('devicechange', route);
    };
  }, [toolbar]);
  return message;
}

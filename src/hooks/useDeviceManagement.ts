// hooks/useDeviceManagement.ts
import { useState, useCallback, useEffect, useRef, MutableRefObject } from 'react';
import { isNull } from '../utils/utils';
import log from 'loglevel';
import { readString, writeStored } from '../utils/appStorage';
import { deprioritizeContinuityDevices } from '../utils/devicePriority';

// Type definitions
interface MediaDeviceInfo {
  deviceId: string;
  kind: string;
  label: string;
}

interface DeviceList {
  audioInputs?: MediaDeviceInfo[];
  videoInputs?: MediaDeviceInfo[];
  audioOutputs?: MediaDeviceInfo[];
}

interface SelectedDevices {
  videoDeviceId?: string | null;
  audioDeviceId?: string | null;
  speakerDeviceId?: string | null;
}

interface DeviceAvailability {
  isVideoAvailable: boolean;
  isAudioAvailable: boolean;
}

interface Client {
  switchVideoDevice: (deviceId: string) => Promise<MediaStream>;
  switchAudioDevice: (deviceId: string) => Promise<MediaStream>;
  switchVideoCameraCapture: (streamId: string, deviceId: string) => void;
  switchAudioInputSource: (streamId: string, deviceId: string) => void;
  muteVideo: (muted: boolean) => Promise<void>;
}

interface RoomState {
  isPlayOnly: boolean;
  publishStreamIdRef: MutableRefObject<string | null>;
}

interface MediaControls {
  setCameraButtonDisabled: (disabled: boolean) => void;
  setMicrophoneButtonDisabled: (disabled: boolean) => void;
  setIsMyCamTurnedOff: (turnedOff: boolean) => void;
  toggleMic: (muted: boolean) => void;
}

interface UseDeviceManagementReturn {
  selectedCamera: string | null;
  selectedMicrophone: string | null;
  selectedSpeaker: string | null;
  devices: DeviceList;
  updateDevicesList: () => Promise<void>;
  cameraSelected: (value: string) => void;
  microphoneSelected: (value: string) => void;
  speakerSelected: (value: string) => Promise<void>;
  getSelectedDevices: () => SelectedDevices;
  setSelectedDevices: (devices: SelectedDevices) => void;
}

export const useDeviceManagement = (
  client: Client,
  roomState: RoomState,
  mediaControls: MediaControls,
  displayMessage: (message: string) => void,
): UseDeviceManagementReturn => {
  const [selectedCamera, setSelectedCamera] = useState<string | null>(
    () => readString('camera') ?? null,
  );
  const [selectedMicrophone, setSelectedMicrophone] = useState<string | null>(
    () => readString('microphone') ?? null,
  );
  const [selectedSpeaker, setSelectedSpeaker] = useState<string | null>(
    () => readString('speaker') ?? null,
  );
  const [devices, setDevices] = useState<DeviceList>({});

  // Use refs to store latest values without triggering re-renders
  const displayMessageRef = useRef(displayMessage);
  const mediaControlsRef = useRef(mediaControls);
  const clientRef = useRef(client);
  const selectedCameraRef = useRef(selectedCamera);
  const selectedMicrophoneRef = useRef(selectedMicrophone);
  const selectedSpeakerRef = useRef(selectedSpeaker);
  const devicesRef = useRef(devices);

  // Keep refs up to date
  useEffect(() => {
    displayMessageRef.current = displayMessage;
  }, [displayMessage]);

  useEffect(() => {
    mediaControlsRef.current = mediaControls;
  }, [mediaControls]);

  useEffect(() => {
    clientRef.current = client;
  }, [client]);

  useEffect(() => {
    selectedCameraRef.current = selectedCamera;
  }, [selectedCamera]);

  useEffect(() => {
    selectedMicrophoneRef.current = selectedMicrophone;
  }, [selectedMicrophone]);

  useEffect(() => {
    selectedSpeakerRef.current = selectedSpeaker;
  }, [selectedSpeaker]);

  useEffect(() => {
    devicesRef.current = devices;
  }, [devices]);

  const getSelectedDevices = useCallback(
    (): SelectedDevices => ({
      videoDeviceId: selectedCameraRef.current,
      audioDeviceId: selectedMicrophoneRef.current,
      speakerDeviceId: selectedSpeakerRef.current,
    }),
    [],
  );

  const setSelectedDevices = useCallback((devices: SelectedDevices): void => {
    if (!isNull(devices.videoDeviceId)) {
      setSelectedCamera(devices.videoDeviceId!);
      writeStored('camera', devices.videoDeviceId!);
    }
    if (!isNull(devices.audioDeviceId)) {
      setSelectedMicrophone(devices.audioDeviceId!);
      writeStored('microphone', devices.audioDeviceId!);
    }
    if (!isNull(devices.speakerDeviceId)) {
      setSelectedSpeaker(devices.speakerDeviceId!);
      writeStored('speaker', devices.speakerDeviceId!);
    }
  }, []);

  const updateDevicesList = useCallback(async (): Promise<void> => {
    try {
      let devices = await navigator.mediaDevices.enumerateDevices();

      // Labels are empty until a capture has run in this page; open only the kinds that exist,
      // so a missing camera or mic doesn't make the whole refresh fail
      const video = devices.some((d) => d.kind === 'videoinput');
      const audio = devices.some((d) => d.kind === 'audioinput');
      if (devices.some((d) => !d.label) && (video || audio)) {
        try {
          const mediaStream = await navigator.mediaDevices.getUserMedia({ video, audio });
          mediaStream.getTracks().forEach((track) => track.stop());
          devices = await navigator.mediaDevices.enumerateDevices();
        } catch (e) {
          log.warn('Could not open devices to read their labels:', e);
        }
      }

      const deviceList: DeviceList = {
        // iPhone/iPad (Continuity) mics last, so a first visit doesn't default to the phone
        audioInputs: deprioritizeContinuityDevices(
          devices.filter((device) => device.kind === 'audioinput'),
        ),
        videoInputs: devices.filter((device) => device.kind === 'videoinput'),
        audioOutputs: devices.filter((device) => device.kind === 'audiooutput'),
      };
      setDevices(deviceList);
    } catch (error) {
      log.error('Error getting device list:', error);
    }
  }, []);

  const switchVideoDeviceById = useCallback(
    (deviceId: string): void => {
      setSelectedDevices({ videoDeviceId: deviceId });
      try {
        clientRef.current.switchVideoDevice(deviceId).then((mediaStream) => {
          if (mediaStream) {
            const tempLocalVideo = document.getElementById('red5pro-publisher') as HTMLVideoElement;
            if (tempLocalVideo) tempLocalVideo.srcObject = mediaStream;
          }
        });
      } catch (e) {
        log.error('Failed to switch camera:', e);
      }
    },
    [setSelectedDevices],
  );

  const cameraSelected = useCallback(
    (value: string): void => {
      if (value.startsWith('facingMode:')) {
        const facingMode = value.split(':')[1] as 'user' | 'environment';
        navigator.mediaDevices
          .getUserMedia({ video: { facingMode } })
          .then((tempStream) => {
            const deviceId = tempStream.getVideoTracks()[0]?.getSettings()?.deviceId;
            tempStream.getTracks().forEach((t) => t.stop());
            if (deviceId) {
              switchVideoDeviceById(deviceId);
            }
          })
          .catch((e) => log.error('Failed to switch camera by facing mode:', e));
        return;
      }
      switchVideoDeviceById(value);
    },
    [switchVideoDeviceById],
  );

  const microphoneSelected = useCallback(
    (value: string): void => {
      setSelectedDevices({ audioDeviceId: value });
      try {
        clientRef.current.switchAudioDevice(value).then((mediaStream) => {
          if (mediaStream) {
            const tempLocalVideo = document.getElementById('red5pro-publisher') as HTMLVideoElement;
            if (tempLocalVideo) tempLocalVideo.srcObject = mediaStream;
          }
        });
      } catch (e) {
        log.error('Failed to switch microphone:', e);
      }
    },
    [setSelectedDevices],
  );

  const speakerSelected = useCallback(
    async (value: string): Promise<void> => {
      let speaker = value;
      if (speaker) {
        setSelectedDevices({ speakerDeviceId: speaker });
      } else {
        speaker = selectedSpeakerRef.current || '';
      }

      try {
        // Find all audio elements that need speaker output switching
        const audioElements = [
          document.getElementById('red5pro-publisher'), // Local publisher video
          ...Array.from(document.querySelectorAll('video[id^="red5pro-subscriber-"]')), // All subscriber video elements
          ...Array.from(document.querySelectorAll('audio[id^="red5pro-subscriber-"]')), // All subscriber audio elements
        ].filter(Boolean) as (HTMLVideoElement | HTMLAudioElement)[];

        // Switch speaker output for each audio/video element
        for (const element of audioElements) {
          if ('setSinkId' in element && typeof element.setSinkId === 'function') {
            try {
              console.log('Sink ID device', speaker);
              await element.setSinkId(speaker);
              log.info(
                `Successfully switched speaker output for element ${element.id || 'unnamed'} to device: ${speaker}`,
              );
            } catch (sinkError) {
              log.warn(
                `Failed to set speaker output for element ${element.id || 'unnamed'}:`,
                sinkError,
              );
              // Continue with other elements even if one fails
            }
          } else {
            log.warn(`setSinkId not supported for element ${element.id || 'unnamed'}`);
          }
        }
      } catch (error) {
        log.error('Failed to switch speaker:', error);
        displayMessageRef.current('Failed to switch speaker output. Please try again.');
      }
    },
    [setSelectedDevices],
  );

  // Helper functions
  const checkDeviceAvailability = useCallback(
    (selectedDevices: SelectedDevices): DeviceAvailability => {
      const videoDevice = devicesRef.current.videoInputs?.find(
        (d) => d.deviceId === selectedDevices.videoDeviceId,
      );
      const audioDevice = devicesRef.current.audioInputs?.find(
        (d) => d.deviceId === selectedDevices.audioDeviceId,
      );

      return {
        isVideoAvailable: Boolean(videoDevice),
        isAudioAvailable: Boolean(audioDevice),
      };
    },
    [],
  );

  const updateMediaControlsBasedOnAvailability = useCallback(
    ({ isVideoAvailable, isAudioAvailable }: DeviceAvailability): void => {
      if (isVideoAvailable) {
        mediaControlsRef.current.setCameraButtonDisabled(false);
      }
      if (isAudioAvailable) {
        mediaControlsRef.current.setMicrophoneButtonDisabled(false);
      }
    },
    [],
  );

  const handleUnavailableVideoDevice = useCallback((): string => {
    const availableCamera = devicesRef.current.videoInputs?.[0];

    if (availableCamera) {
      mediaControlsRef.current.setCameraButtonDisabled(false);
      log.info('Unable to access selected camera, switching to first available camera.');
      displayMessageRef.current(
        'Unable to access selected camera, switching to first available camera.',
      );
      return availableCamera.deviceId;
    } else {
      // No camera available - disable video
      clientRef.current
        .muteVideo(true)
        .then(() => mediaControlsRef.current.setIsMyCamTurnedOff(true));
      mediaControlsRef.current.setCameraButtonDisabled(true);
      log.info('No camera device available.');
      displayMessageRef.current('No camera device available.');
      return '';
    }
  }, []);

  const handleUnavailableAudioDevice = useCallback((): string => {
    const availableAudio = devicesRef.current.audioInputs?.[0];

    if (availableAudio) {
      mediaControlsRef.current.setMicrophoneButtonDisabled(false);
      log.info('Unable to access selected microphone, switching to first available microphone.');
      displayMessageRef.current(
        'Unable to access selected microphone, switching to first available microphone.',
      );
      return availableAudio.deviceId;
    } else {
      // No microphone available - disable audio
      mediaControlsRef.current.toggleMic(true);
      mediaControlsRef.current.setMicrophoneButtonDisabled(true);
      log.info('No microphone device available.');
      displayMessageRef.current('No microphone device available.');
      return '';
    }
  }, []);

  const handleUnavailableDevices = useCallback(
    (
      selectedDevices: SelectedDevices,
      { isVideoAvailable, isAudioAvailable }: DeviceAvailability,
    ): SelectedDevices => {
      const updatedDevices = { ...selectedDevices };
      // '' means we already found none; don't repeat the "no device" handling on every refresh
      const stillNone = (id: string | null | undefined, list?: MediaDeviceInfo[]): boolean =>
        id === '' && !list?.length;

      // Handle video device
      if (
        (!selectedDevices.videoDeviceId || !isVideoAvailable) &&
        !stillNone(selectedDevices.videoDeviceId, devicesRef.current.videoInputs)
      ) {
        updatedDevices.videoDeviceId = handleUnavailableVideoDevice();
      }

      // Handle audio device
      if (
        (!selectedDevices.audioDeviceId || !isAudioAvailable) &&
        !stillNone(selectedDevices.audioDeviceId, devicesRef.current.audioInputs)
      ) {
        updatedDevices.audioDeviceId = handleUnavailableAudioDevice();
      }

      return updatedDevices;
    },
    [handleUnavailableVideoDevice, handleUnavailableAudioDevice],
  );

  const hasDevicesChanged = useCallback(
    (original: SelectedDevices, updated: SelectedDevices): boolean => {
      return (
        original.videoDeviceId !== updated.videoDeviceId ||
        original.audioDeviceId !== updated.audioDeviceId
      );
    },
    [],
  );

  const switchMediaSourcesIfNeeded = useCallback(
    (
      previousVideoId: string | null | undefined,
      previousAudioId: string | null | undefined,
      currentDevices: SelectedDevices,
    ): void => {
      if (!roomState.publishStreamIdRef.current) {
        // Not publishing yet (lobby): the preview opened the system default mic (often a
        // Continuity iPhone), so move it to the microphone we picked
        if (previousVideoId !== currentDevices.videoDeviceId && currentDevices.videoDeviceId) {
          clientRef.current
            .switchVideoDevice(currentDevices.videoDeviceId)
            .then((mediaStream) => {
              const preview = document.getElementById('red5pro-publisher') as HTMLVideoElement;
              if (mediaStream && preview) preview.srcObject = mediaStream;
            })
            .catch((e) => log.error('Failed to switch camera:', e));
        }
        if (previousAudioId !== currentDevices.audioDeviceId && currentDevices.audioDeviceId) {
          clientRef.current
            .switchAudioDevice(currentDevices.audioDeviceId)
            .then((mediaStream) => {
              const preview = document.getElementById('red5pro-publisher') as HTMLVideoElement;
              if (mediaStream && preview) preview.srcObject = mediaStream;
            })
            .catch((e) => log.error('Failed to switch microphone:', e));
        }
        return;
      }

      try {
        // Switch video source if changed
        if (previousVideoId !== currentDevices.videoDeviceId && currentDevices.videoDeviceId) {
          clientRef.current.switchVideoCameraCapture(
            roomState.publishStreamIdRef.current,
            currentDevices.videoDeviceId,
          );
        }

        // Switch audio source if changed or using default
        const shouldSwitchAudio =
          previousAudioId !== currentDevices.audioDeviceId ||
          currentDevices.audioDeviceId === 'default';

        if (shouldSwitchAudio && currentDevices.audioDeviceId) {
          clientRef.current.switchAudioInputSource(
            roomState.publishStreamIdRef.current,
            currentDevices.audioDeviceId,
          );
        }
      } catch (error) {
        log.error('Error while switching video/audio sources', error);
      }
    },
    [roomState.publishStreamIdRef],
  );

  // A removed speaker leaves the browser on the system default while we keep its old id;
  // Firefox and Safari often list no outputs at all, so only act when the list has some
  const checkSpeaker = useCallback((): void => {
    const outputs = devicesRef.current.audioOutputs;
    const speaker = selectedSpeakerRef.current;
    if (!speaker || !outputs?.length || outputs.some((d) => d.deviceId === speaker)) return;

    const fallback = outputs.find((d) => d.deviceId === 'default') ?? outputs[0];
    log.info('Selected speaker is gone, switching to', fallback.label || fallback.deviceId);
    speakerSelected(fallback.deviceId);
  }, [speakerSelected]);

  const checkAndUpdateVideoAudioSources = useCallback((): void => {
    checkSpeaker();

    if (roomState.isPlayOnly) {
      log.info('Play only mode is active, no need to check and update video audio sources.');
      return;
    }

    const selectedDevices = getSelectedDevices();
    const previousVideoDeviceId = selectedDevices.videoDeviceId;
    const previousAudioDeviceId = selectedDevices.audioDeviceId;

    // Check device availability and update UI
    const deviceAvailability = checkDeviceAvailability(selectedDevices);
    updateMediaControlsBasedOnAvailability(deviceAvailability);

    // Handle unavailable or missing devices
    const updatedDevices = handleUnavailableDevices(selectedDevices, deviceAvailability);

    // Update selected devices if changes were made
    if (hasDevicesChanged(selectedDevices, updatedDevices)) {
      setSelectedDevices(updatedDevices);
    }

    // Switch media sources if devices changed
    switchMediaSourcesIfNeeded(previousVideoDeviceId, previousAudioDeviceId, updatedDevices);
  }, [
    checkSpeaker,
    roomState.isPlayOnly,
    getSelectedDevices,
    setSelectedDevices,
    checkDeviceAvailability,
    updateMediaControlsBasedOnAvailability,
    handleUnavailableDevices,
    hasDevicesChanged,
    switchMediaSourcesIfNeeded,
  ]);

  // Run on every loaded list, even an empty one, so losing the last camera or mic is handled
  useEffect(() => {
    if (devices.audioInputs || devices.videoInputs) {
      requestAnimationFrame(() => checkAndUpdateVideoAudioSources());
    }
  }, [devices, checkAndUpdateVideoAudioSources]);

  // Follow devices being plugged in or removed. Plugging one in often fires several events in
  // a row, so wait for them to settle. Only after the first load, so this doesn't open devices
  // before permission is granted.
  const hasLoadedDevices = Boolean(devices.audioInputs || devices.videoInputs);
  useEffect(() => {
    const mediaDevices = navigator.mediaDevices;
    if (!hasLoadedDevices || !mediaDevices?.addEventListener) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const onDeviceChange = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => updateDevicesList(), 500);
    };
    mediaDevices.addEventListener('devicechange', onDeviceChange);
    return () => {
      clearTimeout(timer);
      mediaDevices.removeEventListener('devicechange', onDeviceChange);
    };
  }, [hasLoadedDevices, updateDevicesList]);

  return {
    selectedCamera,
    selectedMicrophone,
    selectedSpeaker,
    devices,
    updateDevicesList,
    cameraSelected,
    microphoneSelected,
    speakerSelected,
    getSelectedDevices,
    setSelectedDevices,
  };
};

import React from 'react';
import { SvgIcon } from '../../SvgIcon.js';
import Menu from '@mui/material/Menu';
import { useTheme } from '@mui/material/styles';
import MenuItem from '@mui/material/MenuItem';
import SettingsDialog from './SettingsDialog.tsx';
import { LayoutSettingsDialog } from './LayoutSettingsDialog.tsx';
import { DiagnosticDialog } from './DiagnosticDialog.tsx';
import type { NoiseSuppressionStatus } from '../../../hooks/useNoiseSuppression';
import {
  ListItemIcon,
  ListItemText,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  FormControlLabel,
  Checkbox,
  Box,
  Chip,
  Typography,
  Collapse,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import GeneralSettingsDialog from './GeneralSettingsDialog.tsx';
import { ThemeList } from '../../../constants/themeList.js';
import { ThemeContext } from '../../../contexts/ThemeContext';
import { saveTheme } from '../../../utils/savedTheme';
import i18n from 'i18next';
import { radii, ToolbarButton, useHoverIntent } from 'truetime-ui';
import { getDialogStyle, getGlassMenuStyle } from '../../../styles/themeUtil.js';
import { MoreVert, PictureInPicture, PictureInPictureAlt } from '@mui/icons-material';
import log from 'loglevel';
import { getRuntimeConfig } from '../../../utils/configStore';
import { isMobile } from 'react-device-detect';
import { RecordingResolutionCheck } from '../../RecordingResolutionCheck';
import { devMenuItems } from './devMenuItems.tsx';
import type { RecordingSources } from '../../../hooks/useRecording';
import {
  DEFAULT_RECORDING_PRESET,
  isResolutionPreset,
  type ResolutionPreset,
} from '../../../utils/recordingResolution';
import { readBoolean, readString, writeStored } from '../../../utils/appStorage';

interface Device {
  deviceId: string;
  label: string;
}

interface DeviceList {
  videoInputs?: Device[];
  audioInputs?: Device[];
  audioOutputs?: Device[];
}

interface Globals {
  desiredTileCount?: number;
}

interface NetworkScore {
  inbound: number;
  outbound: number;
  statsSamples: Record<string, any>;
}

interface ConnectionStatData {
  connectionType?: string;
  outboundVideo?: any;
  inboundVideo?: any;
  outboundAudio?: any;
  inboundAudio?: any;
  candidatePairs?: any[];
  quality?: any;
}

interface Issue {
  type: string;
  reason: string;
  statsSample: {
    description: string;
    severity: 'critical' | 'warning' | 'info';
    connectionId: string;
  };
}

interface PiPInfo {
  text: string;
  disabled: boolean;
  active?: boolean;
}

interface OptionButtonProps {
  onAddFakeParticipant?: () => void;
  onRemoveFakeParticipant?: () => void;
  footer?: boolean;
  glass?: boolean;
  isPlayOnly?: boolean;
  isRecordingActive?: boolean;
  /** Guests and observers may not record on the server; they get on-device recording only */
  canRecordOnServer?: boolean;
  effectsDrawerOpen?: boolean;
  devices?: DeviceList;
  selectedCamera?: string;
  selectedMicrophone?: string;
  selectedSpeaker?: string;
  selectedBackgroundMode?: string;
  outgoingBitrate?: string;
  globals?: Globals;
  layout?: string;
  networkScore?: NetworkScore;
  connectionStats?: Record<string, ConnectionStatData>;
  currentIssues?: Issue[];
  printStatLogs?: boolean;
  noiseSuppressionEnabled?: boolean;
  noiseSuppressionStatus?: NoiseSuppressionStatus;
  toggleNoiseSuppression?: (enabled: boolean) => void;
  noiseSuppressionPercent?: number;
  setNoiseSuppressionPercent?: (percent: number) => void;
  pushToTalkEnabled?: boolean;
  pipSupported?: boolean;
  pipIsOpen?: boolean;
  handleBackgroundReplacement?: (mode: string) => void;
  microphoneSelected?: (deviceId: string) => void;
  cameraSelected?: (deviceId: string) => void;
  speakerSelected?: (deviceId: string) => void;
  setSelectedBackgroundMode?: (mode: string) => void;
  updateOutgoingBitrate?: (bitrate: string) => void;
  handleSetDesiredTileCount?: (count: number) => void;
  changeLayout?: (layout: string) => void;
  setPrintStatLogs?: (printStatLogs: boolean) => void;
  onPushToTalkToggle?: (enabled: boolean) => void;
  openAllParticipantsPiP?: () => void;
  closePiP?: () => void;
  startRecord?: (
    recordSeparately?: boolean,
    serverRecording?: boolean,
    localRecording?: boolean,
  ) => void;
  stopRecord?: (serverRecording?: boolean, localRecording?: boolean) => void;
  isLocalRecordingActive?: boolean;
  startLocalRecording?: () => void;
  stopLocalRecording?: () => void;
  applyRecordingResolution?: (
    preset: ResolutionPreset,
    options?: { raiseCamera?: boolean },
  ) => Promise<RecordingSources>;
  downloadLocalRecording?: (filename?: string) => Promise<boolean>;
  handleEffectsOpen?: (open: boolean) => void;
  updateDevicesList: () => void;
  transcriptionDrawerOpen?: boolean;
  handleTranscriptionDrawerOpen?: (open: boolean) => void;
}

function OptionButton(props: OptionButtonProps) {
  const { t } = useTranslation();
  // The menu opens when the mouse rests on "More options" (like the device pickers); a click or the
  // keyboard pins it as a normal menu
  const [anchorEl, setAnchorEl] = React.useState<HTMLButtonElement | null>(null);
  const menu = useHoverIntent();
  const open = menu.open;
  const [dialogOpen, setDialogOpen] = React.useState<boolean>(false);
  const [settingsSection, setSettingsSection] = React.useState<'audio' | 'video'>('audio');
  const [layoutDialogOpen, setLayoutDialogOpen] = React.useState<boolean>(false);
  const [diagnosticDialogOpen, setDiagnosticDialogOpen] = React.useState<boolean>(false);
  const [generalSettingsDialogOpen, setGeneralSettingsDialogOpen] = React.useState<boolean>(false);
  const [recordingModalOpen, setRecordingModalOpen] = React.useState<boolean>(false);
  const [localRecordingChecked, setLocalRecordingChecked] = React.useState<boolean>(() => {
    return readBoolean('recordLocal') === true;
  });
  const [recordingPreset, setRecordingPreset] = React.useState<ResolutionPreset>(() => {
    const saved = readString('recordingResolution') ?? null;
    return isResolutionPreset(saved) ? saved : DEFAULT_RECORDING_PRESET;
  });
  const [serverSideRecordingChecked, setServerSideRecordingChecked] = React.useState<boolean>(
    () => {
      return readBoolean('recordServerSide') === true;
    },
  );
  const [gridRecordingChecked, setGridRecordingChecked] = React.useState<boolean>(() => {
    return readBoolean('recordGrid') !== false;
  });
  const [recordSeparatelyChecked, setRecordSeparatelyChecked] = React.useState<boolean>(() => {
    return readBoolean('recordSeparately') === true;
  });

  React.useEffect(() => {
    writeStored('recordLocal', localRecordingChecked);
  }, [localRecordingChecked]);

  React.useEffect(() => {
    writeStored('recordServerSide', serverSideRecordingChecked);
  }, [serverSideRecordingChecked]);

  React.useEffect(() => {
    writeStored('recordingResolution', recordingPreset);
  }, [recordingPreset]);

  React.useEffect(() => {
    writeStored('recordGrid', gridRecordingChecked);
  }, [gridRecordingChecked]);

  React.useEffect(() => {
    writeStored('recordSeparately', recordSeparatelyChecked);
  }, [recordSeparatelyChecked]);
  const theme = useTheme();
  const themeContext = React.useContext(ThemeContext);

  const isRecordingEnabled = getRuntimeConfig().VITE_ENABLE_RECORDING === 'true';
  const isCaptionEnabled = getRuntimeConfig().VITE_ENABLE_CLOSED_CAPTION === 'true';

  // Language and theme states
  const [currentLanguage, setCurrentLanguage] = React.useState<string>(
    readString('language') || 'en',
  );
  const [currentTheme, setCurrentTheme] = React.useState<string>(
    themeContext?.currentTheme || ThemeList.Black,
  );

  // Language handler
  const switchLanguage = (value: string): void => {
    writeStored('language', value);
    i18n.changeLanguage(value).then(() => {
      setCurrentLanguage(value);
      log.log('Language switched to', value);
    });
  };

  // Theme handler
  const switchTheme = (value: string): void => {
    saveTheme(value);
    themeContext?.setCurrentTheme(value);
    setCurrentTheme(value);
  };

  // if you select camera then we are going to focus on camera button.
  const [selectFocus, setSelectFocus] = React.useState<string | null>(null);

  const handleClick = (): void => {
    menu.toggle();
  };

  const handleClose = (): void => {
    menu.close();
  };

  const handleDialogOpen = (section: 'audio' | 'video'): void => {
    setSettingsSection(section);
    setDialogOpen(true);
    handleClose();
  };

  const handleDialogClose = (_value?: any): void => {
    setDialogOpen(false);
  };

  const handleDiagnosticDialogOpen = (focus?: string): void => {
    setSelectFocus(focus || null);
    setDiagnosticDialogOpen(true);
    handleClose();
  };

  const handleDiagnosticDialogClose = (_value?: any): void => {
    setDiagnosticDialogOpen(false);
  };

  const handleLayoutDialogOpen = (focus?: string): void => {
    setSelectFocus(focus || null);
    setLayoutDialogOpen(true);
    handleClose();
  };

  const handleLayoutDialogClose = (_value?: any): void => {
    setLayoutDialogOpen(false);
  };

  const handleGeneralSettingsDialogClose = (_value?: any): void => {
    setGeneralSettingsDialogOpen(false);
  };

  // PiP handler
  const handlePiPClick = (): void => {
    if (!props?.pipSupported) {
      console.warn(
        'Picture-in-Picture is not supported in this browser. Please use Chrome 111+ or Edge 111+',
      );
      return;
    }

    if (props?.pipIsOpen) {
      props?.closePiP?.();
    } else {
      props?.openAllParticipantsPiP?.();
    }
    handleClose();
  };

  // Get PiP display info
  const getPiPInfo = (): PiPInfo => {
    if (!props?.pipSupported) {
      return { text: 'Picture-in-Picture (Not Supported)', disabled: true };
    }

    if (props?.pipIsOpen) {
      return {
        text: `Close Picture-in-Picture`,
        disabled: false,
        active: true,
      };
    }

    return {
      text: `Picture-in-Picture`,
      disabled: false,
    };
  };

  // Get menu icon color
  const getMenuIconColor = (): string => {
    return theme.palette.themeColor[99]; // Pure white for menu icons
  };

  const canRecordOnServer = props?.canRecordOnServer ?? true;
  const serverRecordingChosen = serverSideRecordingChecked && canRecordOnServer;

  const handleStartRecording = (): void => {
    setRecordingModalOpen(true);
    handleClose();
  };

  const handleRecordingModalClose = (): void => {
    setRecordingModalOpen(false);
  };

  const handleRecordingConfirm = (): void => {
    const recordSeparately = serverRecordingChosen && recordSeparatelyChecked;
    props?.startRecord?.(recordSeparately, serverRecordingChosen, localRecordingChecked);
    if (localRecordingChecked && props.startLocalRecording) {
      props.startLocalRecording();
    }
    setRecordingModalOpen(false);
  };

  const handleStopRecording = (): void => {
    props?.stopRecord?.(props.isRecordingActive && canRecordOnServer, props.isLocalRecordingActive);
    if (props.isLocalRecordingActive && props.stopLocalRecording) {
      props.stopLocalRecording();
    }
    handleClose();
  };

  const handleFullScreenToggle = (): void => {
    if (!document.fullscreenElement) {
      document.documentElement
        .requestFullscreen()
        .then((r) => log.log('Fullscreen is requested', r));
    } else {
      document.exitFullscreen().then((r) => log.log('Fullscreen is exited', r));
    }
    handleClose();
  };

  const handleVirtualEffects = (): void => {
    props?.handleEffectsOpen?.(!props?.effectsDrawerOpen);
    handleClose();
  };

  const handleTranscriptionToggle = (): void => {
    props?.handleTranscriptionDrawerOpen?.(!props?.transcriptionDrawerOpen);
    handleClose();
  };

  const pipInfo = getPiPInfo();

  return (
    <>
      <SettingsDialog
        open={dialogOpen}
        onClose={handleDialogClose}
        section={settingsSection}
        devices={props?.devices}
        selectedCamera={props?.selectedCamera}
        cameraSelected={props?.cameraSelected}
        selectedMicrophone={props?.selectedMicrophone}
        selectedSpeaker={props?.selectedSpeaker}
        speakerSelected={props?.speakerSelected}
        selectedBackgroundMode={props?.selectedBackgroundMode}
        setSelectedBackgroundMode={props?.setSelectedBackgroundMode}
        outgoingBitrate={props?.outgoingBitrate}
        updateOutgoingBitrate={props?.updateOutgoingBitrate}
        pushToTalkEnabled={props?.pushToTalkEnabled}
        onPushToTalkToggle={props?.onPushToTalkToggle}
        microphoneSelected={props?.microphoneSelected}
        noiseSuppressionEnabled={props?.noiseSuppressionEnabled}
        noiseSuppressionStatus={props?.noiseSuppressionStatus}
        onNoiseSuppressionToggle={props?.toggleNoiseSuppression}
        noiseSuppressionPercent={props?.noiseSuppressionPercent}
        onNoiseSuppressionPercentChange={props?.setNoiseSuppressionPercent}
      />
      <LayoutSettingsDialog
        open={layoutDialogOpen}
        onClose={handleLayoutDialogClose}
        //@ts-expect-error - prop type mismatch with legacy component props
        globals={props?.globals}
        handleSetDesiredTileCount={props?.handleSetDesiredTileCount}
        layout={props?.layout}
        changeLayout={props?.changeLayout}
      />
      <DiagnosticDialog
        open={diagnosticDialogOpen}
        onClose={handleDiagnosticDialogClose}
        selectFocus={selectFocus}
        networkScore={props?.networkScore}
        connectionStats={props?.connectionStats}
        currentIssues={props?.currentIssues}
        noiseSuppressionEnabled={props?.noiseSuppressionEnabled}
        noiseSuppressionStatus={props?.noiseSuppressionStatus}
        printStatLogs={props?.printStatLogs || false}
        setPrintStatLogs={props?.setPrintStatLogs || (() => {})}
      />
      <GeneralSettingsDialog
        open={generalSettingsDialogOpen}
        onClose={handleGeneralSettingsDialogClose}
        currentLanguage={currentLanguage}
        switchLanguage={switchLanguage}
        currentTheme={currentTheme}
        switchTheme={switchTheme}
      />
      <Dialog
        open={recordingModalOpen}
        onClose={handleRecordingModalClose}
        // Up to 444px wide, and never wider than the screen (a fixed min-width overflowed phones)
        fullWidth
        maxWidth="xs"
        PaperProps={{
          sx: (theme) => ({
            ...getDialogStyle(theme),
            [theme.breakpoints.down('sm')]: { px: 3 },
          }),
        }}
      >
        <DialogTitle>{t('Recording Options')}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {t(
              'Pick where this meeting is captured. Cloud and on-device are separate recordings — select either or both.',
            )}
          </Typography>
          {canRecordOnServer && (
            <Box
              sx={{
                border: '1px solid',
                borderColor: serverSideRecordingChecked ? 'error.main' : 'divider',
                borderRadius: `${radii.control}px`,
                p: 1,
                mb: 1.5,
              }}
            >
              <FormControlLabel
                sx={{ alignItems: 'flex-start', width: '100%', m: 0 }}
                control={
                  <Checkbox
                    checked={serverSideRecordingChecked}
                    onChange={(e) => setServerSideRecordingChecked(e.target.checked)}
                  />
                }
                label={
                  <Box sx={{ pt: 1 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <Typography fontWeight={600}>{t('Server-side recording')}</Typography>
                      <Chip label={t('SERVER-SIDE')} size="small" />
                    </Box>
                    <Typography variant="body2" color="text.secondary">
                      {t(
                        'Recorded on Red5 Cloud as an MP4 file, independent of your device and connection. Best for sharing and long sessions.',
                      )}
                    </Typography>
                  </Box>
                }
              />
              <Collapse in={serverSideRecordingChecked}>
                <Box sx={{ pl: 4, pr: 1, pb: 0.5 }}>
                  <FormControlLabel
                    control={
                      <Checkbox
                        size="small"
                        checked={gridRecordingChecked}
                        onChange={(e) => setGridRecordingChecked(e.target.checked)}
                      />
                    }
                    sx={{ alignItems: 'flex-start', width: '100%', m: 0, mt: 1 }}
                    label={
                      <Box>
                        <Typography fontWeight={500}>{t('Grid recording')}</Typography>
                        <Typography variant="body2" color="text.secondary">
                          {t('Records the meeting grid view as a single MP4 file.')}
                        </Typography>
                      </Box>
                    }
                  />
                  <FormControlLabel
                    control={
                      <Checkbox
                        size="small"
                        checked={recordSeparatelyChecked}
                        onChange={(e) => setRecordSeparatelyChecked(e.target.checked)}
                      />
                    }
                    sx={{ alignItems: 'flex-start', width: '100%', m: 0, mt: 1.5 }}
                    label={
                      <Box>
                        <Typography fontWeight={500}>
                          {t('Record participants separately')}
                        </Typography>
                        <Typography variant="body2" color="text.secondary">
                          {t(
                            "Records each participant's audio and video as an independent MP4 file.",
                          )}
                        </Typography>
                      </Box>
                    }
                  />
                </Box>
              </Collapse>
            </Box>
          )}
          <Box
            sx={{
              border: '1px solid',
              borderColor: localRecordingChecked ? 'error.main' : 'divider',
              borderRadius: `${radii.control}px`,
              p: 1,
            }}
          >
            <FormControlLabel
              sx={{ alignItems: 'flex-start', width: '100%', m: 0 }}
              control={
                <Checkbox
                  checked={localRecordingChecked}
                  onChange={(e) => setLocalRecordingChecked(e.target.checked)}
                />
              }
              label={
                <Box sx={{ pt: 1 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Typography fontWeight={600}>{t('Local recording')}</Typography>
                    <Chip label={t('ON DEVICE')} size="small" />
                  </Box>
                  <Typography variant="body2" color="text.secondary">
                    {t(
                      'Saved straight to this device as a single file. Captures the meeting exactly as you see it.',
                    )}
                  </Typography>
                </Box>
              }
            />
            {localRecordingChecked && props.applyRecordingResolution && (
              <RecordingResolutionCheck
                open={recordingModalOpen}
                preset={recordingPreset}
                onPresetChange={setRecordingPreset}
                applyResolution={props.applyRecordingResolution}
              />
            )}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleRecordingModalClose}>{t('Cancel')}</Button>
          <Button
            onClick={handleRecordingConfirm}
            variant="contained"
            disabled={
              (!serverRecordingChosen && !localRecordingChecked) ||
              (serverRecordingChosen && !gridRecordingChecked && !recordSeparatelyChecked)
            }
          >
            {t('Start Recording')}
          </Button>
        </DialogActions>
      </Dialog>

      <ToolbarButton
        id="settings-button"
        size="narrow"
        icon={<MoreVert />}
        label={t('More options')}
        tone={open ? 'active' : 'default'}
        aria-controls={open ? 'basic-menu' : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        ref={setAnchorEl}
        hideTooltip={open}
        onClick={handleClick}
        {...menu.triggerProps}
      />
      <Menu
        id="basic-menu"
        anchorEl={anchorEl}
        open={open}
        onClose={handleClose}
        // Opened by hover: no backdrop and no focus move, and the full-screen layer lets the
        // pointer through, so leaving the button and the menu closes it. Pinned: a normal menu.
        hideBackdrop={!menu.pinned}
        disableAutoFocus={!menu.pinned}
        disableEnforceFocus={!menu.pinned}
        disableRestoreFocus={!menu.pinned}
        slotProps={{
          root: { sx: { pointerEvents: menu.pinned ? undefined : 'none' } },
        }}
        MenuListProps={{
          'aria-labelledby': 'settings-button',
          ...menu.panelProps,
        }}
        anchorOrigin={{
          vertical: 'top',
          horizontal: 'left',
        }}
        transformOrigin={{
          vertical: 'bottom',
          horizontal: 'left',
        }}
        PaperProps={{
          sx: { ...getGlassMenuStyle(theme, 'secondary', true), pointerEvents: 'auto' },
        }}
      >
        {/*
        <MenuItem key="general-settings" onClick={() => handleGeneralSettingsDialogOpen()}>
          <ListItemIcon>
            <SvgIcon size={24} viewBox="0 0 500 500" name={'settings'} color={getMenuIconColor()} />
          </ListItemIcon>
          <ListItemText
            id="general-button"
          >
            {t("General")}
          </ListItemText>
        </MenuItem>
        */}

        <MenuItem key="layout" onClick={() => handleLayoutDialogOpen()} id="change-layout-button">
          <ListItemIcon>
            <SvgIcon
              size={24}
              viewBox="0 0 500 500"
              name={'change-layout'}
              color={getMenuIconColor()}
            />
          </ListItemIcon>
          <ListItemText>{t('Change Layout')}</ListItemText>
        </MenuItem>

        {props?.isPlayOnly === false && [
          <MenuItem
            key="audio-settings"
            onClick={() => {
              props?.updateDevicesList();
              handleDialogOpen('audio');
            }}
            id="audio-settings"
          >
            <ListItemIcon>
              <SvgIcon
                size={24}
                viewBox="0 0 500 500"
                name={'microphone'}
                color={getMenuIconColor()}
              />
            </ListItemIcon>
            <ListItemText>{t('Audio Settings')}</ListItemText>
          </MenuItem>,
          <MenuItem
            key="video-settings"
            onClick={() => {
              props?.updateDevicesList();
              handleDialogOpen('video');
            }}
            id="video-settings"
          >
            <ListItemIcon>
              <SvgIcon size={24} viewBox="0 0 500 500" name={'camera'} color={getMenuIconColor()} />
            </ListItemIcon>
            <ListItemText>{t('Video Settings')}</ListItemText>
          </MenuItem>,
        ]}

        {/* Picture-in-Picture Menu Item */}
        {!isMobile && (
          <MenuItem
            key="picture-in-picture"
            onClick={handlePiPClick}
            disabled={pipInfo.disabled}
            id="picture-in-picture-button"
            // The menu's own selected state marks an open picture-in-picture window
            selected={pipInfo.active}
          >
            <ListItemIcon>
              {props?.pipSupported ? (
                <PictureInPicture
                  sx={{
                    color: getMenuIconColor(),
                    opacity: pipInfo.disabled ? 0.5 : 1,
                  }}
                />
              ) : (
                <PictureInPictureAlt
                  sx={{
                    color: getMenuIconColor(),
                    opacity: 0.5,
                  }}
                />
              )}
            </ListItemIcon>
            <ListItemText
              primary={pipInfo.text}
              sx={{
                '& .MuiListItemText-primary': {
                  color: pipInfo.disabled ? 'text.disabled' : 'text.primary',
                  fontWeight: pipInfo.active ? 500 : 400,
                },
              }}
            />
          </MenuItem>
        )}

        {props?.isRecordingActive === false && props?.isLocalRecordingActive === false && (
          <MenuItem
            key="start-recording"
            onClick={isRecordingEnabled ? handleStartRecording : undefined}
            disabled={!isRecordingEnabled}
            id="start-recording-button"
          >
            <ListItemIcon>
              <SvgIcon
                size={24}
                viewBox="0 0 500 500"
                name={'camera'}
                color={getMenuIconColor()}
                // @ts-expect-error - prop type mismatch with legacy component props
                style={{ opacity: !isRecordingEnabled ? 0.5 : 1 }}
              />
            </ListItemIcon>
            <ListItemText
              primary={
                !isRecordingEnabled
                  ? t('Upgrade your plan to support recording')
                  : t('Start Record')
              }
              sx={{
                '& .MuiListItemText-primary': {
                  color: !isRecordingEnabled ? 'text.disabled' : 'text.primary',
                },
              }}
            />
          </MenuItem>
        )}

        {(props?.isRecordingActive === true || props?.isLocalRecordingActive === true) && (
          <MenuItem
            key="stop-recording"
            onClick={isRecordingEnabled ? handleStopRecording : undefined}
            disabled={!isRecordingEnabled}
            id="stop-recording-button"
          >
            <ListItemIcon>
              <SvgIcon
                size={24}
                viewBox="0 0 500 500"
                name={'camera'}
                color={getMenuIconColor()}
                // @ts-expect-error - prop type mismatch with legacy component props
                style={{ opacity: !isRecordingEnabled ? 0.5 : 1 }}
              />
            </ListItemIcon>
            <ListItemText
              primary={
                !isRecordingEnabled ? t('Upgrade your plan to support recording') : t('Stop Record')
              }
              sx={{
                '& .MuiListItemText-primary': {
                  color: !isRecordingEnabled ? 'text.disabled' : 'text.primary',
                },
              }}
            />
          </MenuItem>
        )}

        <MenuItem key="full-screen" onClick={handleFullScreenToggle} id="full-screen">
          <ListItemIcon>
            <SvgIcon
              size={24}
              viewBox="0 0 500 500"
              name={document.fullscreenElement ? 'exit-full-screen' : 'full-screen'}
              color={getMenuIconColor()}
            />
          </ListItemIcon>
          <ListItemText>
            {document.fullscreenElement ? t('Exit full screen') : t('Full screen')}
          </ListItemText>
        </MenuItem>

        {props?.isPlayOnly === false && !isMobile && (
          <MenuItem key="virtual-effects" onClick={handleVirtualEffects} id="virtual-effects">
            <ListItemIcon>
              <SvgIcon
                size={24}
                viewBox="0 0 500 500"
                name={'virtual-effects'}
                color={getMenuIconColor()}
              />
            </ListItemIcon>
            <ListItemText>{t('Virtual Effects')}</ListItemText>
          </MenuItem>
        )}

        <MenuItem key="diagnostic" onClick={() => handleDiagnosticDialogOpen()} id="diagnostic">
          <ListItemIcon>
            <SvgIcon
              size={24}
              viewBox="0 0 500 500"
              name={'diagnostic'}
              color={getMenuIconColor()}
            />
          </ListItemIcon>
          <ListItemText>{t('Diagnostic')}</ListItemText>
        </MenuItem>

        <MenuItem
          key="transcription"
          onClick={isCaptionEnabled ? handleTranscriptionToggle : undefined}
          disabled={!isCaptionEnabled}
          id="transcription"
        >
          <ListItemIcon>
            <SvgIcon
              size={24}
              viewBox="0 0 500 500"
              name={'call-settings'}
              color={getMenuIconColor()}
              // @ts-expect-error - prop type mismatch with legacy component props
              style={{ opacity: !isCaptionEnabled ? 0.5 : 1 }}
            />
          </ListItemIcon>
          <ListItemText
            primary={
              !isCaptionEnabled
                ? t('Upgrade your plan to support closed captioning')
                : t('Transcriptions')
            }
            sx={{
              '& .MuiListItemText-primary': {
                color: !isCaptionEnabled ? 'text.disabled' : 'text.primary',
              },
            }}
          />
        </MenuItem>

        <MenuItem
          key="report-problem"
          component={'a'}
          href={'https://customer.support.red5.net/servicedesk/customer/portal/3/group/8/create/39'}
          target={'_blank'}
          rel="noopener noreferrer"
        >
          <ListItemIcon>
            <SvgIcon size={24} viewBox="0 0 500 500" name={'report'} color={getMenuIconColor()} />
          </ListItemIcon>
          <ListItemText>{t('Report Problem')}</ListItemText>
        </MenuItem>
        {devMenuItems({
          onAddFakeParticipant: props?.onAddFakeParticipant,
          onRemoveFakeParticipant: props?.onRemoveFakeParticipant,
          currentTheme,
          onThemeChange: switchTheme,
        })}
      </Menu>
    </>
  );
}

export default OptionButton;

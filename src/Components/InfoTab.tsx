import { JSX } from 'react';
import { Box } from '@mui/material';
import { ContentCopy } from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import { enqueueSnackbar } from 'notistack';
import { Button, Heading, Text, radii, themeColors } from 'truetime-ui';

interface InfoTabProps {
  appVersion: string;
  buildTime: string;
  meetingLink: string;
  /** The meeting link with its host key, shown only to someone who joined with one */
  hostLink?: string;
}

function InfoTab({ appVersion, buildTime, meetingLink, hostLink }: InfoTabProps): JSX.Element {
  const { t } = useTranslation();

  const copyLink = async (link: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(link);
      enqueueSnackbar(t('Link copied'), { variant: 'info', autoHideDuration: 1500 });
    } catch (error) {
      // Browsers without the clipboard API, or without permission to use it
      console.error('Failed to copy to clipboard:', error);
      enqueueSnackbar(t('Failed to copy link'), { variant: 'error', autoHideDuration: 1500 });
    }
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%' }}>
      {/* Joining info, centred in the panel */}
      <Box
        sx={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          gap: 2,
          px: 1,
        }}
      >
        <Box>
          <Heading level={3} variant="h6">
            {t('Joining info')}
          </Heading>
          <Text tone="muted" variant="body2" sx={{ mt: 0.5 }}>
            {t('Share this link to invite people to the meeting')}
          </Text>
        </Box>

        <Box
          id="meeting-link"
          sx={(theme) => ({
            width: '100%',
            px: 2,
            py: 1.5,
            borderRadius: `${radii.container}px`,
            backgroundColor: themeColors(theme).surface,
            wordBreak: 'break-all',
          })}
        >
          <Text variant="body2" mono>
            {meetingLink}
          </Text>
        </Box>

        <Button
          id="copy-joining-info-button"
          shape="pill"
          color="secondary"
          startIcon={<ContentCopy fontSize="small" />}
          onClick={() => copyLink(meetingLink)}
        >
          {t('Copy joining info')}
        </Button>

        {hostLink && (
          <Box>
            <Button
              id="copy-host-link-button"
              shape="pill"
              variant="text"
              color="inherit"
              startIcon={<ContentCopy fontSize="small" />}
              onClick={() => copyLink(hostLink)}
            >
              {t('Copy host link')}
            </Button>
            <Text tone="muted" variant="caption" component="div">
              {t('Anyone with the host link can host this meeting. Share it only with co-hosts.')}
            </Text>
          </Box>
        )}
      </Box>

      {/* Build details */}
      <Box sx={{ p: 2, textAlign: 'center' }}>
        <Text variant="caption" tone="muted" component="div">
          {t('Version')} {appVersion}
        </Text>
        {appVersion.endsWith('-beta') && (
          <Text variant="caption" tone="muted" component="div">
            {t('Build')} {buildTime}
          </Text>
        )}
      </Box>
    </Box>
  );
}

export default InfoTab;

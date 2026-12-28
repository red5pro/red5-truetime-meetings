import * as React from 'react';
import Drawer from '@mui/material/Drawer';
import { styled, useTheme, Theme } from '@mui/material/styles';
import Grid from '@mui/material/Grid2';
import { useTranslation } from 'react-i18next';
import CloseDrawerButton from './DrawerButton';
import { getRed5DrawerStyle } from '../styles/themeUtil';
import InfoTab from './InfoTab';
import { getRuntimeConfig } from '../utils/configStore';
import { Heading, radii } from 'truetime-ui';

interface InfoDrawerProps {
  infoDrawerOpen?: boolean;
  handleInfoDrawerOpen?: (open: boolean) => void;
  handleMessageDrawerOpen?: (open: boolean) => void;
  handleParticipantListOpen?: (open: boolean) => void;
  handleEffectsOpen?: (open: boolean) => void;
  handleLocalRecordingDrawerOpen?: (open: boolean) => void;
  handleTranscriptionDrawerOpen?: (open: boolean) => void;
}

// @ts-expect-error - styled() theme callback param type mismatch
const Red5Drawer = styled(Drawer)(({ theme }: { theme: Theme }) =>
  getRed5DrawerStyle(theme, theme.palette.themeColor?.[60], false),
);

const InfoGrid = styled(Grid)(({ theme }: { theme: Theme }) => ({
  position: 'relative',
  padding: 16,
  background: theme.palette.themeColor?.[60],
  borderRadius: radii.container,
}));

const TabGrid = styled(Grid)(({}: { theme: Theme }) => ({
  position: 'relative',
  height: '100%',
  paddingBottom: 16,
  paddingTop: 16,
  flexWrap: 'nowrap',
}));

const InfoDrawer = React.memo<InfoDrawerProps>((props) => {
  const { t } = useTranslation();
  const theme = useTheme();

  const appVersion: string = getRuntimeConfig().VITE_VERSION || 'unknown';
  const buildTime: string = getRuntimeConfig().VITE_BUILD_TIME || 'unknown';

  // Credentials stay out of the link people are invited with: a conference token (`token`) is one
  // person's identity and role, and never shared; hosts copy the host key separately,
  // when it works: only with Google sign-in on
  const currentUrl = new URL(window.location.href);
  currentUrl.searchParams.delete('token');
  const canHost =
    getRuntimeConfig().VITE_ENABLE_GOOGLE_AUTH === 'true' && currentUrl.searchParams.has('host');
  const hostLink: string | undefined = canHost ? currentUrl.href : undefined;
  currentUrl.searchParams.delete('host');
  const meetingLink: string = currentUrl.href;

  return (
    <Red5Drawer
      anchor="right"
      id="info-drawer"
      open={props?.infoDrawerOpen}
      variant="persistent"
      PaperProps={{ style: { pointerEvents: props?.infoDrawerOpen ? 'auto' : 'none' } }}
    >
      <InfoGrid
        container
        direction="column"
        style={{
          flexWrap: 'nowrap',
          height: '100%',
          overflow: 'hidden',
          background: theme.palette.themeColor?.[60],
        }}
      >
        <Grid container justifyContent="space-between" alignItems="center">
          <Heading level={2} variant="h6">
            {t('Meeting Details')}
          </Heading>
          <CloseDrawerButton
            handleInfoDrawerOpen={(open: boolean) => props?.handleInfoDrawerOpen?.(open)}
            handleMessageDrawerOpen={(open: boolean) => props?.handleMessageDrawerOpen?.(open)}
            handleParticipantListOpen={(open: boolean) => props?.handleParticipantListOpen?.(open)}
            handleEffectsOpen={(open: boolean) => props?.handleEffectsOpen?.(open)}
            handleLocalRecordingDrawerOpen={(open: boolean) =>
              props?.handleLocalRecordingDrawerOpen?.(open)
            }
            handleTranscriptionDrawerOpen={(open: boolean) =>
              props?.handleTranscriptionDrawerOpen?.(open)
            }
          />
        </Grid>
        <Grid
          container
          justifyContent="space-between"
          alignItems="center"
          style={{ flex: '1 1 auto', overflowY: 'hidden' }}
        >
          <TabGrid container sx={{ pb: 0 }} direction="column">
            <InfoTab
              meetingLink={meetingLink}
              hostLink={hostLink}
              appVersion={appVersion}
              buildTime={buildTime}
            />
          </TabGrid>
        </Grid>
      </InfoGrid>
    </Red5Drawer>
  );
});

InfoDrawer.displayName = 'InfoDrawer';

export default InfoDrawer;

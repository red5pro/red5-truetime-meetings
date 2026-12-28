import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TrueTimeThemeProvider } from 'truetime-ui';
import InfoDrawer from './InfoDrawer';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('notistack', () => ({ enqueueSnackbar: vi.fn() }));
const runtimeConfig = { VITE_ENABLE_GOOGLE_AUTH: 'true' };
vi.mock('../utils/configStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/configStore')>()),
  getRuntimeConfig: () => runtimeConfig,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  window.history.replaceState({}, '', '/');
  runtimeConfig.VITE_ENABLE_GOOGLE_AUTH = 'true';
});

/** Opens Meeting details at `url`; returns the link it shows for sharing */
function sharedLinkAt(url: string): string {
  window.history.replaceState({}, '', url);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      <TrueTimeThemeProvider>
        <InfoDrawer infoDrawerOpen />
      </TrueTimeThemeProvider>,
    ),
  );
  // The drawer renders in a portal
  return document.querySelector('#meeting-link')?.textContent ?? '';
}

describe('InfoDrawer', () => {
  it('leaves the host key out of the link to share, and offers the host link apart', () => {
    const link = sharedLinkAt('/team-sync?host=k3y&playOnly=true');

    expect(link).toBe(`${window.location.origin}/team-sync?playOnly=true`);
    expect(document.querySelector('#copy-host-link-button')).not.toBeNull();
  });

  it('offers no host link without Google sign-in, and still leaves the key out', () => {
    runtimeConfig.VITE_ENABLE_GOOGLE_AUTH = 'false';
    const link = sharedLinkAt('/team-sync?host=k3y');

    expect(link).toBe(`${window.location.origin}/team-sync`);
    expect(document.querySelector('#copy-host-link-button')).toBeNull();
  });

  it('shares the link as it is when there is no host key', () => {
    const link = sharedLinkAt('/team-sync');

    expect(link).toBe(`${window.location.origin}/team-sync`);
    expect(document.querySelector('#copy-host-link-button')).toBeNull();
  });
});

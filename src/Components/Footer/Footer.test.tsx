import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TrueTimeThemeProvider } from 'truetime-ui';
import Footer from './Footer';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));
vi.mock('react-router-dom', () => ({ useParams: () => ({ id: 'team-sync' }) }));
const runtimeConfig = { VITE_ENABLE_EXTERNAL_STREAMS: 'true' };
vi.mock('../../utils/configStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/configStore')>()),
  getRuntimeConfig: () => runtimeConfig,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  document.body.innerHTML = '';
  runtimeConfig.VITE_ENABLE_EXTERNAL_STREAMS = 'true';
});

// Footer switches to the narrow layout (everything under "More") below 1000px
const WIDE = 1400;
const NARROW = 600;

function renderFooter(canUseExternalStreams: boolean, viewportWidth: number) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      <TrueTimeThemeProvider>
        <Footer
          {...({
            canUseExternalStreams,
            viewportWidth,
            isPlayOnly: false,
            devices: [],
            updateDevicesList: vi.fn(),
            handleExternalStreamsDrawerOpen: vi.fn(),
          } as unknown as ComponentProps<typeof Footer>)}
        />
      </TrueTimeThemeProvider>,
    ),
  );
}

/** The external streams item in the narrow layout's "More" menu, or undefined */
const narrowMenuItem = () => {
  act(() => document.querySelector<HTMLElement>('#more-button')!.click());
  return document.querySelector('#more-options-external-streams-button');
};

describe('Footer: external streams', () => {
  it('shows the toolbar button to someone who may use them', () => {
    renderFooter(true, WIDE);

    expect(document.querySelector('#external-streams-button')).not.toBeNull();
  });

  it('hides the toolbar button from everyone else', () => {
    renderFooter(false, WIDE);

    expect(document.querySelector('#external-streams-button')).toBeNull();
  });

  it('lists external streams under More for someone who may use them', () => {
    renderFooter(true, NARROW);

    expect(narrowMenuItem()?.textContent).toBe('External Streams');
  });

  it('leaves external streams out of More for everyone else', () => {
    renderFooter(false, NARROW);

    expect(narrowMenuItem()).toBeNull();
  });

  it('says when external streams are not part of the plan', () => {
    runtimeConfig.VITE_ENABLE_EXTERNAL_STREAMS = 'false';
    renderFooter(true, NARROW);

    expect(narrowMenuItem()?.textContent).toBe('Upgrade your plan to support external streams');
  });
});

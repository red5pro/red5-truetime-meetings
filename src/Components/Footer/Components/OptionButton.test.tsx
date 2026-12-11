import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TrueTimeThemeProvider } from 'truetime-ui';
import OptionButton from './OptionButton';
import { writeStored } from '../../../utils/appStorage';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../../../utils/configStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../utils/configStore')>()),
  getRuntimeConfig: () => ({ VITE_ENABLE_RECORDING: 'true' }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement;

beforeEach(() => {
  localStorage.clear();
  // Both recordings ticked last time
  writeStored('recordServerSide', true);
  writeStored('recordLocal', true);
  writeStored('recordGrid', true);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  document.body.innerHTML = '';
});

function renderButton({
  canRecordOnServer,
  recording = false,
}: {
  canRecordOnServer?: boolean;
  recording?: boolean;
}) {
  const startRecord = vi.fn();
  const stopRecord = vi.fn();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      <TrueTimeThemeProvider>
        <OptionButton
          {...({
            footer: true,
            isRecordingActive: recording,
            isLocalRecordingActive: recording,
            canRecordOnServer,
            startRecord,
            stopRecord,
            startLocalRecording: vi.fn(),
            stopLocalRecording: vi.fn(),
          } as unknown as ComponentProps<typeof OptionButton>)}
        />
      </TrueTimeThemeProvider>,
    ),
  );
  return { startRecord, stopRecord };
}

const click = (selector: string) =>
  act(() => document.querySelector<HTMLElement>(selector)!.click());

const buttonWithText = (text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (button) => button.textContent === text,
  )!;

/** Opens More options → Start Record */
const openRecordingDialog = () => {
  click('#settings-button');
  click('#start-recording-button');
};

describe('OptionButton: recording', () => {
  it('offers a host server-side recording, and starts both', () => {
    const { startRecord } = renderButton({ canRecordOnServer: true });
    openRecordingDialog();

    expect(document.body.textContent).toContain('Server-side recording');
    act(() => buttonWithText('Start Recording').click());
    expect(startRecord).toHaveBeenCalledWith(false, true, true);
  });

  it('offers a participant on-device recording only, whatever was ticked before', () => {
    const { startRecord } = renderButton({ canRecordOnServer: false });
    openRecordingDialog();

    expect(document.body.textContent).not.toContain('Server-side recording');
    expect(document.body.textContent).toContain('Local recording');
    act(() => buttonWithText('Start Recording').click());
    expect(startRecord).toHaveBeenCalledWith(false, false, true);
  });

  it('lets a host stop the server recording', () => {
    const { stopRecord } = renderButton({ canRecordOnServer: true, recording: true });
    click('#settings-button');
    click('#stop-recording-button');

    expect(stopRecord).toHaveBeenCalledWith(true, true);
  });

  it('stops only the on-device recording for a participant', () => {
    const { stopRecord } = renderButton({ canRecordOnServer: false, recording: true });
    click('#settings-button');
    click('#stop-recording-button');

    expect(stopRecord).toHaveBeenCalledWith(false, true);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useConferenceActions } from './useConferenceActions';
import type { UserRole } from '../constants/userRoles';

vi.mock('../utils/conferenceConfig', () => ({
  getBackendConfig: () => ({
    host: 'https://config.example.com',
    shouldGenerateToken: true,
    apiEndpoints: { generateToken: '/api/generate-token' },
  }),
}));
// The pre-join check goes straight to Red5, whose answer is mocked below
vi.mock('../utils/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../utils/utils')>()),
  isConfigServiceAvailable: () => false,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement;

beforeEach(() => {
  // 405 from the WHIP test endpoint means the node group is up
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ status: 405 })),
  );
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState({}, '', '/');
});

function renderActions({
  role = 'publisher' as UserRole,
  googleToken = null as string | null,
  postData = vi.fn(async () => ({ token: 'signed-token', role: 'publisher' })),
} = {}) {
  const client = {
    conferenceClient: { current: { mediaStreamManager: { getCurrentStream: () => null } } },
    joinRoom: vi.fn(async (..._args: unknown[]) => {}),
    leaveRoom: vi.fn(),
    sendEvent: vi.fn(),
    setPublisherName: vi.fn(),
  };
  const roomState = {
    streamName: 'Alex',
    isPlayOnly: false,
    setIsJoining: vi.fn(),
    setIsWaitingApproval: vi.fn(),
    setPublishStreamId: vi.fn(),
    setLeaveRoomError: vi.fn(),
    setLeftTheRoom: vi.fn(),
    setIsReconnecting: vi.fn(),
  };
  const setRole = vi.fn();
  const displayMessage = vi.fn();
  const result: { current: ReturnType<typeof useConferenceActions> | null } = { current: null };

  function Probe() {
    result.current = useConferenceActions(
      client as never,
      roomState as never,
      { isMyCamTurnedOff: false, isMyMicMuted: false } as never,
      {} as never,
      postData as never,
      role,
      vi.fn(),
      displayMessage,
      vi.fn(async () => {}),
      googleToken,
      setRole,
    );
    return null;
  }

  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(<Probe />));

  const join = () => act(() => result.current!.joinRoom('team-sync', 'Alex_1'));
  return { join, client, roomState, setRole, displayMessage, postData };
}

/** The body of the token request */
const tokenRequest = (postData: ReturnType<typeof vi.fn>) => postData.mock.calls[0][1];

describe('useConferenceActions: joining', () => {
  it('sends the host key from the link with the token request', async () => {
    window.history.replaceState({}, '', '/team-sync?host=k3y_-AbC');
    const actions = renderActions();
    await actions.join();

    expect(actions.postData).toHaveBeenCalledWith(
      'https://config.example.com/api/generate-token',
      expect.objectContaining({ roomId: 'team-sync', userId: 'Alex_1', hostKey: 'k3y_-AbC' }),
      expect.anything(),
    );
  });

  it('sends no host key without one in the link', async () => {
    const actions = renderActions();
    await actions.join();

    expect(tokenRequest(actions.postData).hostKey).toBeUndefined();
  });

  it('joins with the role the config service granted', async () => {
    const actions = renderActions({
      postData: vi.fn(async () => ({ token: 'signed-token', role: 'admin' })),
    });
    await actions.join();

    expect(actions.setRole).toHaveBeenCalledWith('admin');
    expect(actions.client.joinRoom.mock.calls[0][3]).toBe('admin');
  });

  it('waits for approval when it is granted guest instead', async () => {
    const actions = renderActions({
      postData: vi.fn(async () => ({ token: 'signed-token', role: 'guest' })),
    });
    await actions.join();

    expect(actions.setRole).toHaveBeenCalledWith('guest');
    expect(actions.roomState.setIsWaitingApproval).toHaveBeenCalledWith(true);
    expect(actions.client.joinRoom.mock.calls[0][3]).toBe('guest');
  });

  it('keeps its role when the config service grants the one asked for', async () => {
    const actions = renderActions();
    await actions.join();

    expect(actions.setRole).not.toHaveBeenCalled();
    expect(actions.client.joinRoom.mock.calls[0][3]).toBe('publisher');
  });

  it('asks a signed-in user to sign in again when the service refuses the sign-in', async () => {
    const actions = renderActions({
      googleToken: 'google-id-token',
      postData: vi.fn(async () => {
        throw new Error('HTTP error! status: 401 ');
      }),
    });
    await actions.join();

    expect(actions.displayMessage).toHaveBeenCalledWith(
      'Your sign-in has expired. Reload the page and sign in again.',
    );
    expect(actions.client.joinRoom).not.toHaveBeenCalled();
  });

  it('gives a guest session the general error instead', async () => {
    const actions = renderActions({
      googleToken: 'guest',
      postData: vi.fn(async () => {
        throw new Error('HTTP error! status: 401 ');
      }),
    });
    await actions.join();

    expect(actions.displayMessage).toHaveBeenCalledWith(
      'There was an error generating the token. Please try again.',
    );
  });
});

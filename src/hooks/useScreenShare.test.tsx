import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useScreenShare } from './useScreenShare';

const postData = vi.fn(async () => ({ token: 'screen-share-token' }));
vi.mock('./usePostRequest', () => ({ usePostRequest: () => ({ postData }) }));
vi.mock('../utils/conferenceConfig', () => ({
  getBackendConfig: () => ({
    host: 'https://config.example.com',
    shouldGenerateToken: true,
    apiEndpoints: { generateToken: '/api/generate-token' },
  }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  postData.mockClear();
});

describe('useScreenShare', () => {
  it("asks for the screen share's token with the user's own conference token", async () => {
    const startScreenShare = vi.fn(async () => {});
    const conferenceClient = {
      getIsJoined: () => true,
      startScreenShare,
      stopScreenShare: vi.fn(),
    };
    const result: { current: ReturnType<typeof useScreenShare> | null } = { current: null };

    function Probe() {
      result.current = useScreenShare(
        { current: conferenceClient } as never,
        { current: 'Alex_1' },
        'Alex',
        'team-sync',
        'admin',
        vi.fn(),
        'my-conference-token',
      );
      return null;
    }

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root!.render(<Probe />));

    await act(async () => {
      await result.current!.handleStartScreenShare();
    });

    expect(postData).toHaveBeenCalledWith(
      'https://config.example.com/api/generate-token',
      expect.objectContaining({ userId: 'Alex_1-screenshare', roomId: 'team-sync', role: 'admin' }),
      { headers: { Authorization: 'Bearer my-conference-token' } },
    );
    expect(startScreenShare).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'screen-share-token' }),
    );
  });
});

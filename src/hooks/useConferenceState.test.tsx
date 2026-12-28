import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useConferenceState } from './useConferenceState';

const auth = { isGuest: false };
vi.mock('../contexts/GoogleAuthContext', () => ({ useGoogleAuth: () => auth }));
vi.mock('react-router-dom', () => ({ useParams: () => ({ id: 'team-sync' }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  auth.isGuest = false;
  window.history.replaceState({}, '', '/');
});

/** The role the meeting starts with when opened at `url` */
function initialRole(url: string): string {
  window.history.replaceState({}, '', url);
  let role = '';
  function Probe() {
    role = useConferenceState().role;
    return null;
  }
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(<Probe />));
  return role;
}

describe('useConferenceState: the role from the link', () => {
  it.each([
    ['/team-sync?role=admin', 'publisher'],
    ['/team-sync?role=moderator', 'publisher'],
    ['/team-sync', 'publisher'],
    ['/team-sync?role=observer', 'subscriber'],
    ['/team-sync?role=guest', 'guest'],
  ])('%s starts as %s', (url, role) => {
    expect(initialRole(url)).toBe(role);
  });

  it('keeps a guest session a guest, even with ?role=admin', () => {
    auth.isGuest = true;

    expect(initialRole('/team-sync?role=admin')).toBe('guest');
  });
});

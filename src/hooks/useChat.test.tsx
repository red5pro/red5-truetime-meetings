import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useChat } from './useChat';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement;

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
});

const ME = 'Me_1';
const HOST = 'Host_1';
const PARTICIPANT = 'Sam_1';

const PARTICIPANTS = {
  [ME]: { uid: ME, role: 'publisher' },
  [HOST]: { uid: HOST, role: 'admin' },
  [PARTICIPANT]: { uid: PARTICIPANT, role: 'publisher' },
};

type Participants = Record<string, { uid?: string; role?: string }>;

function renderChat(participants: Participants = PARTICIPANTS) {
  const toggleMic = vi.fn();
  const setRaisedHands = vi.fn();
  const showInfo = vi.fn();
  const result: { current: ReturnType<typeof useChat> | null } = { current: null };

  function Probe({ list }: { list: Participants }) {
    result.current = useChat(
      { current: null },
      { current: ME },
      'Me',
      false,
      vi.fn(),
      vi.fn(),
      setRaisedHands,
      toggleMic,
      showInfo,
      list,
    );
    return null;
  }

  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(<Probe list={participants} />));

  const rerender = (list: Participants) => act(() => root!.render(<Probe list={list} />));
  return { result, toggleMic, setRaisedHands, showInfo, rerender };
}

let timetoken = 0;
/** A message as PubNub delivers it: `publisher` is who really sent it */
const message = (publisher: string, body: Record<string, unknown>) => ({
  messageEvent: { timetoken: String(++timetoken), publisher, message: body },
});

const send = (
  chat: ReturnType<typeof renderChat>,
  publisher: string,
  body: Record<string, unknown>,
) => act(() => chat.result.current!.handleChatMessage(message(publisher, body) as never));

describe('useChat: mute requests', () => {
  const muteMe = { eventType: 'TURN_YOUR_MIC_OFF', streamId: ME, senderStreamName: 'Host' };

  it('mutes when a host asks', () => {
    const chat = renderChat();
    send(chat, HOST, muteMe);

    expect(chat.toggleMic).toHaveBeenCalledWith(true);
  });

  it('ignores a participant who asks', () => {
    const chat = renderChat();
    send(chat, PARTICIPANT, muteMe);

    expect(chat.toggleMic).not.toHaveBeenCalled();
    expect(chat.showInfo).not.toHaveBeenCalled();
  });

  it('ignores a sender who is not in the meeting', () => {
    const chat = renderChat();
    send(chat, 'Stranger_1', muteMe);

    expect(chat.toggleMic).not.toHaveBeenCalled();
  });

  it('goes by who sent it, not by what the message claims', () => {
    const chat = renderChat();
    send(chat, PARTICIPANT, { ...muteMe, senderStreamId: HOST, role: 'admin' });

    expect(chat.toggleMic).not.toHaveBeenCalled();
  });

  it("ignores a host's request to mute someone else", () => {
    const chat = renderChat();
    send(chat, HOST, { ...muteMe, streamId: PARTICIPANT });

    expect(chat.toggleMic).not.toHaveBeenCalled();
  });

  it('knows a host who joined after the chat started', () => {
    const chat = renderChat({ [ME]: PARTICIPANTS[ME] });
    chat.rerender(PARTICIPANTS);
    send(chat, HOST, muteMe);

    expect(chat.toggleMic).toHaveBeenCalledWith(true);
  });
});

describe('useChat: raised hands', () => {
  /** What the hook did to the list of raised hands, applied to `before` */
  const applied = (setRaisedHands: ReturnType<typeof vi.fn>, before: string[]) =>
    (setRaisedHands.mock.calls[0][0] as (prev: string[]) => string[])(before);

  it("raises the sender's hand, whatever stream id the message names", () => {
    const chat = renderChat();
    send(chat, PARTICIPANT, {
      eventType: 'RAISED_HAND',
      isRaisedHand: true,
      senderStreamId: HOST,
    });

    expect(applied(chat.setRaisedHands, [])).toEqual([PARTICIPANT]);
  });

  it("lowers only the sender's own hand", () => {
    const chat = renderChat();
    send(chat, PARTICIPANT, {
      eventType: 'RAISED_HAND',
      isRaisedHand: false,
      senderStreamId: HOST,
    });

    expect(applied(chat.setRaisedHands, [HOST, PARTICIPANT])).toEqual([HOST]);
  });
});

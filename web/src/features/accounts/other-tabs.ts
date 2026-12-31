// The browser carries these messages between the open tabs of our site. No server is involved.
const CHANNEL = 'loopline-sign-out';
// Apart from the one above: a tab with an older version would read this message as a sign-out.
const ASK_AGAIN_CHANNEL = 'loopline-ask-again';

/** Sends the user's id, so a tab that already belongs to somebody else can ignore it. */
export function tellOtherTabs(userId: string): void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(userId);
  channel.close();
}

/** Calls `onSignOut` when a user signed out in another tab. Returns the function that stops it. */
export function listenToOtherTabs(onSignOut: (userId: string) => void): () => void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (event: MessageEvent<unknown>) => {
    // It can come from a tab with an older version of the app.
    if (typeof event.data === 'string') onSignOut(event.data);
  };
  return () => {
    channel.close();
  };
}

/** After a password reset: somebody else may be signed in now, so each tab asks the server (D153). */
export function tellOtherTabsToAskAgain(): void {
  const channel = new BroadcastChannel(ASK_AGAIN_CHANNEL);
  // Without an id: the server says who it is, and a message proves nothing.
  channel.postMessage(null);
  channel.close();
}

/** Calls `onAskAgain` after a password reset in another tab. Returns the function that stops it. */
export function listenForAskAgain(onAskAgain: () => void): () => void {
  const channel = new BroadcastChannel(ASK_AGAIN_CHANNEL);
  channel.onmessage = () => {
    onAskAgain();
  };
  return () => {
    channel.close();
  };
}

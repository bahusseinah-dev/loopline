// The browser carries these messages between the open tabs of our site. No server is involved.
const CHANNEL = 'loopline-sign-out';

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

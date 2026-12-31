// The script of stream.html, the hidden frame that is connected to Yahoo's stream of prices. The page keeps it apart
// from everything (sandbox): it has no storage and can't reach the page, and Yahoo isn't told the address of the site.
// It lasts as long as its connection: the page makes a new one for the next, and takes it away to end this one.
import { readMessage } from "./stream-message.ts";

/** Only to our own page. */
const tell = (what: unknown) => parent.postMessage(what, location.origin);

// Opened by itself it has nobody to tell.
if (parent !== window) {
  const socket = new WebSocket("wss://streamer.finance.yahoo.com/?version=2");
  socket.onopen = () => tell("open");
  socket.onclose = () => tell("closed");
  socket.onmessage = ({ data }) => {
    const said = readMessage(data);
    if (said) tell(said);
  };
  addEventListener("message", ({ source, data }: MessageEvent<{ leave: string[]; follow: string[] }>) => {
    if (source !== parent || socket.readyState !== WebSocket.OPEN) return;
    if (data.leave.length) socket.send(JSON.stringify({ unsubscribe: data.leave }));
    if (data.follow.length) socket.send(JSON.stringify({ subscribe: data.follow }));
  });
}

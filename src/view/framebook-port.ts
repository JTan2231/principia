interface PortTransport {
  readonly registerHandler: (receive: (data: unknown) => void) => void;
  readonly send: (packet: unknown) => void;
}

// A port belongs to one document for its full lifetime. Closing the port drops its handlers.
const framebookPort = (port: Pick<MessagePort, "postMessage" | "addEventListener" | "start">): PortTransport => ({
  registerHandler: (receive: (data: unknown) => void): void => {
    port.addEventListener("message", (event: { readonly data: unknown }) => { receive(event.data); });
    port.start();
  },
  send: (packet: unknown): void => { port.postMessage(packet); },
});

export { framebookPort };

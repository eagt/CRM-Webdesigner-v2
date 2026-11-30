import net from "node:net";

/**
 * A tiny SMTP server for the adapter tests: no TLS, no login. A recipient
 * containing `reject` is refused (550), one containing `tempfail` is deferred
 * (451); anything else is accepted and kept in `received`.
 */
export interface TestSmtpServer {
  port: number;
  received: { from: string; to: string[]; data: string }[];
  close(): Promise<void>;
}

export async function startSmtpServer(): Promise<TestSmtpServer> {
  const received: TestSmtpServer["received"] = [];
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => undefined);
    let from = "";
    let to: string[] = [];
    let data: string | null = null;
    let buffer = "";
    socket.write("220 test ESMTP\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      for (;;) {
        if (data !== null) {
          const end = buffer.indexOf("\r\n.\r\n");
          if (end === -1) return;
          received.push({ from, to, data: buffer.slice(0, end) });
          buffer = buffer.slice(end + 5);
          data = null;
          socket.write("250 2.0.0 OK queued\r\n");
          continue;
        }
        const eol = buffer.indexOf("\r\n");
        if (eol === -1) return;
        const line = buffer.slice(0, eol);
        buffer = buffer.slice(eol + 2);
        const verb = line.slice(0, 4).toUpperCase();
        if (verb === "EHLO") socket.write("250-test\r\n250 8BITMIME\r\n");
        else if (verb === "HELO") socket.write("250 test\r\n");
        else if (verb === "MAIL") {
          from = line;
          to = [];
          socket.write("250 OK\r\n");
        } else if (verb === "RCPT") {
          if (/reject/i.test(line)) socket.write("550 5.1.1 no such user\r\n");
          else if (/tempfail/i.test(line))
            socket.write("451 4.3.0 try again later\r\n");
          else {
            to.push(line);
            socket.write("250 OK\r\n");
          }
        } else if (verb === "DATA") {
          data = "";
          socket.write("354 go ahead\r\n");
        } else if (verb === "QUIT") {
          socket.end("221 bye\r\n");
        } else socket.write("250 OK\r\n");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as net.AddressInfo;
  return {
    port,
    received,
    close: () =>
      new Promise<void>((resolve) => {
        for (const s of sockets) s.destroy();
        server.close(() => resolve());
      }),
  };
}

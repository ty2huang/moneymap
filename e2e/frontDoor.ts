import { createServer, request } from "node:http";
import { connect } from "node:net";

const PHONE_SIGN_IN = "/api/auth/phone/sign-in";
const GOOGLE = "/stand-in-for-google";

interface Options {
  port: number;
  cloudPort: number;
  people: () => Promise<readonly { id: string; name: string }[]>;
  // Signs someone in as if they came back from Google, and gives the code for their app.
  codeFor: (userId: string, challenge: string) => Promise<string>;
}

// Everything goes on to the cloud, except the page of Google's that phone apps are sent to. In its place is one with a
// link for each person who has an account.
export async function startFrontDoor({ port, cloudPort, people, codeFor }: Options) {
  const target = { host: "localhost", port: cloudPort };

  async function google(url: URL): Promise<{ page: string } | { goTo: string }> {
    const [app, challenge] = [url.searchParams.get("app"), url.searchParams.get("challenge") ?? ""];
    const chosen = url.searchParams.get("person");
    if (chosen) return { goTo: `${app}://signed-in?code=${await codeFor(chosen, challenge)}` };
    const links = (await people()).map(({ id, name }) => {
      const query = new URLSearchParams([...url.searchParams, ["person", id]]);
      return `<p><a href="${GOOGLE}?${query}">Continue as ${name}</a></p>`;
    });
    return {
      page: `<!doctype html><meta name="viewport" content="width=device-width"><title>Sign in</title>
        <body style="font: 20px sans-serif; padding: 40px 24px">${links.join("")}</body>`,
    };
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://localhost:${port}`);
    if (url.pathname === GOOGLE) {
      const answer = await google(url);
      if ("goTo" in answer) res.writeHead(302, { Location: answer.goTo }).end();
      else res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(answer.page);
      return;
    }
    const options = { ...target, path: req.url, method: req.method, headers: req.headers };
    const forwarded = request(options, (answer) => {
      const { statusCode = 502, headers } = answer;
      const isToGoogle = headers.location?.startsWith("https://accounts.google.com/");
      if (isToGoogle && url.pathname === PHONE_SIGN_IN) headers.location = GOOGLE + url.search;
      res.writeHead(statusCode, headers);
      answer.pipe(res);
    });
    forwarded.on("error", () => res.writeHead(502).end());
    req.pipe(forwarded);
  });
  // WebSockets.
  server.on("upgrade", (req, socket, head) => {
    const cloud = connect(target, () => {
      const headers = req.rawHeaders.reduce(
        (text, part, i) => text + part + (i % 2 ? "\r\n" : ": "),
        "",
      );
      cloud.write(`${req.method} ${req.url} HTTP/1.1\r\n${headers}\r\n`);
      cloud.write(head);
      cloud.pipe(socket).pipe(cloud);
    });
    cloud.on("error", () => socket.destroy());
    socket.on("error", () => cloud.destroy());
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    // Not "localhost", which is an IPv6 address on Windows, and phones only find the IPv4 one.
    server.listen(port, "127.0.0.1", resolve);
  });
  return {
    stop() {
      server.closeAllConnections();
      server.close();
    },
  };
}

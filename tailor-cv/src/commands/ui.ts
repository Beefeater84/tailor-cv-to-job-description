// `ui`: the groups page in the browser.
import { startUiServer, DEFAULT_PORT } from "../ui/server.ts";
import { UsageError } from "./command.ts";
import { storageCommand } from "./storage-command.ts";

export const ui = storageCommand({
  name: "ui",
  usage: "[--port <port>]",
  summary: "open the page of the vacancy groups on 127.0.0.1; it runs until Ctrl+C",
  count: [0, 0],
  options: ["port"],
  async run({ root, options }) {
    const value = options.port?.at(-1) ?? String(DEFAULT_PORT);
    if (!/^\d+$/.test(value) || Number(value) > 65_535) throw new UsageError(`Invalid port: ${value}`);
    const { url } = await startUiServer({ root }, Number(value));
    console.log(`Groups page: ${url}\nData: ${root}\nStop it with Ctrl+C`);
  },
});

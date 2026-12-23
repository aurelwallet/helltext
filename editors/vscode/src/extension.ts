import type { ExtensionContext } from "vscode";
import {
  LanguageClient,
  TransportKind,
  type ServerOptions,
} from "vscode-languageclient/node";

let client: LanguageClient | undefined;

export async function activate(context: ExtensionContext) {
  const path = context.asAbsolutePath("dist/server.js");
  const server: ServerOptions = {
    run: { module: path, transport: TransportKind.ipc },
    debug: { module: path, transport: TransportKind.ipc },
  };
  client = new LanguageClient("helltext", "HellText", server, {
    documentSelector: [{ language: "helltext" }],
    synchronize: { configurationSection: "helltext" },
  });
  await client.start();
}

export async function deactivate() {
  await client?.stop();
}

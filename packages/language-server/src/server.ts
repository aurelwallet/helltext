import { TextDocument } from "vscode-languageserver-textdocument";
import {
  createConnection,
  DiagnosticSeverity,
  ProposedFeatures,
  TextDocuments,
  TextDocumentSyncKind,
  type Diagnostic,
} from "vscode-languageserver/node";

import { check, formatted, type Options } from "./check";
import { complete, hover } from "./features";

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);
let canAsk = false;

connection.onInitialize(({ capabilities }) => {
  canAsk = !!capabilities.workspace?.configuration;
  return {
    capabilities: {
      textDocumentSync: TextDocumentSyncKind.Incremental,
      documentFormattingProvider: true,
      hoverProvider: true,
      completionProvider: { triggerCharacters: ["(", ","] },
    },
  };
});

async function options(uri: string): Promise<Options> {
  if (!canAsk) return { aurelFields: true };
  const settings = await connection.workspace.getConfiguration({
    scopeUri: uri,
    section: "helltext",
  });
  return { aurelFields: settings?.aurelFields !== false };
}

async function publish(document: TextDocument) {
  const problems = check(document.getText(), await options(document.uri));
  const diagnostics: Diagnostic[] = problems.map((problem) => ({
    range: {
      start: { line: problem.line, character: problem.start },
      end: { line: problem.line, character: problem.end },
    },
    message: problem.message,
    severity:
      problem.severity === "error"
        ? DiagnosticSeverity.Error
        : DiagnosticSeverity.Warning,
    source: "HellText",
  }));
  await connection.sendDiagnostics({ uri: document.uri, diagnostics });
}

// A problem sending diagnostics is logged, not left to stop the server.
function republish(document: TextDocument): void {
  publish(document).catch((error: unknown) =>
    connection.console.error(`HellText: ${String(error)}`),
  );
}

documents.onDidChangeContent(({ document }) => republish(document));
documents.onDidClose(({ document }) =>
  connection.sendDiagnostics({ uri: document.uri, diagnostics: [] }),
);
connection.onDidChangeConfiguration(() => {
  for (const document of documents.all()) republish(document);
});

connection.onDocumentFormatting(({ textDocument }) => {
  const document = documents.get(textDocument.uri);
  if (!document) return [];
  const source = document.getText();
  const out = formatted(source);
  if (out === null || out === source) return [];
  return [
    {
      range: {
        start: { line: 0, character: 0 },
        end: document.positionAt(source.length),
      },
      newText: out,
    },
  ];
});

connection.onHover(({ textDocument, position }) => {
  const document = documents.get(textDocument.uri);
  if (!document) return null;
  return hover(document.getText(), position.line, position.character);
});

connection.onCompletion(({ textDocument, position }) => {
  const document = documents.get(textDocument.uri);
  if (!document) return [];
  return complete(document.getText(), position.line, position.character);
});

documents.listen(connection);
connection.listen();

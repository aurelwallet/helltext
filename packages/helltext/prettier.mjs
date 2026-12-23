// Prettier for .hell files (src/format.ts). The formatter is loaded only
// when there's one to format, so the rest of the repo still formats before
// this package is built.
export const languages = [
  {
    name: "HellText",
    parsers: ["helltext"],
    extensions: [".hell"],
    vscodeLanguageIds: ["helltext"],
  },
];

export const parsers = {
  helltext: {
    astFormat: "helltext",
    async parse(text) {
      const { format } = await import("./dist/index.js");
      return { type: "file", text: format(text), length: text.length };
    },
    locStart: () => 0,
    locEnd: (node) => node.length,
  },
};

export const printers = {
  helltext: { print: (path) => path.node.text },
};

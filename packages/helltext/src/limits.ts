// SPEC.md section 17. Lengths count Unicode code points.
export const LIMITS = {
  messageLength: 2_000,
  recipesPerFile: 100,
  stepsPerRecipe: 200,
  nesting: 4,
  patternLength: 1_000,
  variablesPerRecipe: 50,
  // A value made by a recipe (text joined or replaced, a number multiplied)
  // past these has no value, so it can't grow without end.
  textLength: 10_000,
  // How deep expressions nest in a compiled file, so reading one can't
  // run out of stack.
  expressionDepth: 64,
  decimalDigits: 40,
  // Steps all of a file's patterns may take on one message, so no pattern
  // can run for a very long time.
  patternSteps: 1_000_000,
} as const;

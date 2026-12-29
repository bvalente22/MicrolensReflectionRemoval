# Coding style

The JavaScript in this project follows the layout of the PixInsight Class Library (PCL) coding guidelines, and of the official V8 scripts that ship with PixInsight. The PCL guidelines are written for C++ and say nothing about JavaScript, so their rules are applied here by analogy. This page restates the rules in this project's own words. No PixInsight source is reproduced.

## Layout

- **Indentation:** three spaces, and never tabs.
- **Braces:** each brace goes on its own line, aligned with the statement that opens it. An empty body is written `{}`. A body of one statement takes no braces, unless a comment comes with that statement.
- **`switch`:** each `case` label lines up with its `switch`.
- **One statement per line.** `else` goes on its own line, and `else if` stays together on one line. Don't follow an `if` that ends in `return` with an `else`.
- **Parentheses:**
  - Put one space inside the parentheses of control statements and of function calls and definitions: `if ( x > 0 )`, `MLRMedian( values )`, `function MLRMAD( x, center )`.
  - An empty argument list has no spaces: `rng.uniform()`.
  - There is no space between a function name and its `(`.
  - Grouping parentheses (`(a + b)/c`) and subscripts (`a[i]`) take no inner spaces.
- **Operators:** use spaces around assignment and comparison operators, and none for unary operators (`++i`, `-x`). Tight products and quotients (`2*h/3`) are fine.
- **Alignment:** align trailing comments and the values of consecutive `#define` lines.

## Names

- **Classes and functions** use PascalCase, with the project prefix `MLR`: `MLRRandom`, `MLRSolveNNLS`. The exception is `main()`, which follows PJSR convention.
- **Acronyms** are fully capitalised: `MLRMAD`, `MLRSolveNNLS`.
- **Variables, parameters and data members** use camelBack: `maxEvaluations`, `rCore`.
- **Booleans** read as statements: `isValid`, `hasSpare`, `converged`.
- **Visibility:** non-public members start with `m_`, and module-level private state starts with `s_` (`s_MLRBiweightNormalizers`).
- **Constants** that the preprocessor substitutes are written `#define MLR_NAME value`, in upper case with the `MLR_` prefix.

## Files

- Every file starts with the project banner: the product line, the file name with its release date, the version, the copyright and a pointer to the MIT licence. Every file ends with an `// EOF <file> - Released <date>` line between rule lines.
- Every PJSR source file is wrapped in include guards named after the file. The guard closes with a comment that repeats the name: `#ifndef __MLRNumerics_js`, `#define __MLRNumerics_js`, …, `#endif   // __MLRNumerics_js`.
- **Includes:** each file includes what it depends on, using quoted paths relative to itself (`#include "MLRNumerics.js"`). Files in `src/core/` never include `<pjsr/...>` headers.
- **Top-level symbols** are declared with `function Name()` or `var Name = class`. Included files then share them, and the Node loader can reach them as properties of the context. A top-level `let`, `const` or `class` can be reached only through the loader's `get()`.
- **Section separators:** sections inside a file are separated by a rule line `// ----...` (80 columns) plus a one-line title.

## Core rules (`src/core/`)

- Use only ES2020, typed arrays and plain objects. Don't use PJSR objects, `console`, `Date`, `Intl` or `Math.random`, and don't generate code from strings. Logging and cancellation arrive as callbacks. The seam test and the bare Node context enforce this.
- Pixel centres sit at integer coordinates.
- **Input arrays** can come from another realm: in the tests, they are created outside the vm context. So inputs are treated as array-likes, never checked with `instanceof`, and results are compared element by element.
- **Determinism:** the same inputs always give bit-identical outputs. Randomness comes only from a seeded `MLRRandom`.
- Keep the source ASCII.

## Example

```js
// ----------------------------------------------------------------------------
// MicrolensReflectionRemoval - PixInsight JavaScript Runtime (PJSR) script
// ----------------------------------------------------------------------------
// MLRExample.js - Released 2026-11-29
// ----------------------------------------------------------------------------
//
// This file is part of MicrolensReflectionRemoval script version 0.0.1
//
// Copyright (c) 2026 Brian Valente
//
// Use of this source code is governed by the MIT License, which can be found
// in the LICENSE file at the root of this distribution.
// ----------------------------------------------------------------------------

#ifndef __MLRExample_js
#define __MLRExample_js

#include "MLRNumerics.js"

#define MLR_EXAMPLE_MIN_COUNT    3

/*
 * Returns the robust centre of the samples above floor, or NaN when fewer
 * than MLR_EXAMPLE_MIN_COUNT remain.
 */
function MLRCentreAbove( samples, floor )
{
   let kept = [];
   for ( let i = 0; i < samples.length; ++i )
      if ( samples[i] > floor )
         kept.push( samples[i] );
   if ( kept.length < MLR_EXAMPLE_MIN_COUNT )
      return NaN;
   return MLRBiweightLocation( kept );
}

#endif   // __MLRExample_js

// ----------------------------------------------------------------------------
// EOF MLRExample.js - Released 2026-11-29
```

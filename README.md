# Svachalita

A finite automata lab in the browser: build DFAs and NFAs, run strings through them step by step, convert and minimize.

## The name

*Svachalita* (स्वचालित) is Sanskrit for "self-moving" or "automatic", from *sva* (self) and *chalita* (set in motion). That is what an automaton is: a machine that moves from state to state on its own, one input symbol at a time, with nobody steering.

## Features

- **Two ways to define an automaton.** Type it in a small text format, or build it on the canvas with tools for states, transitions, accepting states, the start state and deletion. Both views stay in sync.
- **State diagram rendered as SVG** with automatic breadth-first layout, curved edges for two-way pairs, self-loops, and drag-to-arrange. "Tidy layout" puts everything back.
- **Step-through simulation.** Type an input string, then step forward and back, play, or jump to the end. Active states and the transitions just taken light up; the tape shows what has been read.
- **NFA to DFA** by subset construction, with ε-closures and a dead state when needed. A legend shows which NFA states each DFA state stands for.
- **DFA minimization** by partition refinement (Moore's algorithm). Unreachable states are dropped first and missing moves are completed with a dead state.
- **Regular expression to ε-NFA** with Thompson's construction. Supports `|`, `*`, `+`, `?`, parentheses, implicit concatenation and `\` escapes.
- Transition table, automaton classification (DFA, NFA, ε-NFA; complete or partial), undo, light and dark themes.
- Keyboard: every tool is a button, states are focusable, Enter applies the current tool to the focused state and arrow keys nudge it in Move mode.

## The text format

```
# accepts strings over {a,b} that end in "ab"
start q0
accept q2
q0 a -> q1
q0 b -> q0
q1 a -> q1
q1 b -> q2
q2 a -> q1
q2 b -> q0
```

| Line | Meaning |
| --- | --- |
| `start q0` | initial state |
| `accept q2 q3` | accepting states |
| `states q4` | declare a state with no transitions |
| `q0 a,b -> q1` | one transition per symbol |
| `q1 eps -> q2` | empty move (`eps`, `epsilon` or `ε`) |
| `# ...` | comment |

Symbols are single characters. State names are any text without spaces.

## Run locally

No build step and no dependencies. Either open the file directly:

```
open index.html          # macOS
start index.html         # Windows
xdg-open index.html      # Linux
```

or serve the folder:

```
python -m http.server 8000
# then visit http://localhost:8000
```

The site is static, so it is GitHub Pages ready: push the folder and enable Pages on the branch root.

## Usage examples

Load "NFA: third symbol from the end is 1", press **NFA to DFA**, and the status line reports:

```
Subset construction built 8 DFA states from 4 NFA states.
DFA, complete. 8 states, alphabet {0, 1}.
```

Load "DFA with equivalent states" and press **Minimize DFA**:

```
Minimized from 6 to 3 states in 2 refinement rounds.
M0 = {A,B}
M1 = {C,D,E}
M2 = {F}
```

Type `(a|b)*abb` into the regular expression box and press **Build**:

```
Thompson construction gave an ε-NFA with 14 states and 16 transitions.
```

Converting that to a DFA and minimizing it gives the textbook four-state machine. Running `abaab` through the "ends in ab" example ends with:

```
Accepted. Finished in {q2}.
```

## Files

- `index.html`, `style.css`: page and styling
- `automata.js`: parsing, simulation, subset construction, minimization, Thompson construction and layout, with no DOM access
- `app.js`: diagram rendering and interaction

## License

MIT. See [LICENSE](LICENSE).

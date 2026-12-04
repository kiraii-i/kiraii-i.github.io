# ToDo

- [x] **Python editing workspace:** Provide a VS Code–inspired responsive IDE for writing and editing Python, with file explorer, editor tabs, syntax-highlighted code, keyboard-friendly controls, and cursor position.
- [x] **File management:** Let users create, edit, select, download, and delete Python files from the explorer; preserve the workspace in this browser.
- [x] **Python packages:** Let users add/install and remove tracked Python packages, load installed packages before program execution in the browser’s Pyodide WebAssembly runtime, and show install or runtime errors.
- [x] **Terminal controls:** Provide program output and errors in a terminal panel; let users hide/show it with a visible control and Ctrl+~ shortcut.
- [x] **Interactive terminal:** Provide a terminal command input where `run` executes the current Python file; include `help`, `clear`, `ls`, `pwd`, `python <file.py>`, and `pip install <package>` commands.
- [x] **Themes:** Provide a VS Code-inspired dark theme as the default and a Light option; persist the selected theme in this browser.
- [x] **Editor typing assistance:** Auto-close matching parentheses, brackets, braces and quote pairs; offer selectable Python keyword, built-in, method, and in-file function completions while editing.
- [x] **Python execution:** Run Python in the browser using a WebAssembly runtime, with Run/Stop actions and visible output/errors.
- [x] **Project and file controls:** Let users rename the project folder and Python files, create and delete Python files from Explorer, switch among open files in tabs across the editor top, and close each tab with an X; keep file contents and the project name saved in this browser.
- [x] **Keyboard run and terminal layout:** Make Ctrl+Left run the active Python file and stop an active run; remove the “Your output will appear here” empty card and the separate “Run file” control; place the command input at the top of Terminal so commands such as `run` are typed inline above output.
- [x] **Python `input()` support:** For simple `input()` calls, collect one response per detected source call site in browser prompts before execution, echo the prompt and response in Terminal, and restore Python's original `input` function after the run; dynamic repeated input in loops is not a live terminal prompt.

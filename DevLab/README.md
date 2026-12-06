# DevLab — Python & C Cloud IDE

React / Express / tRPC / Drizzle starter, adapted from the Sandbox web-db-user template.

## Runtime package management

The browser IDE includes a package manager for Python and C. Python packages
are installed into the Pyodide WebAssembly runtime with `micropip`; Pyodide
packages and compatible pure-Python or WebAssembly wheels are supported. A
package that cannot be installed remains visible with its error and can be
retried or removed. Removing an installed package rebuilds the Python runtime
to clear its modules and session state, then reinstalls the packages that
remain selected. This requires a network connection in the browser.

The C manager selects standard headers provided by the GCC compiler and adds
them to each compile request. The Math entry also supplies the `-lm` linker
flag. The current Wandbox integration does not install arbitrary third-party C
libraries, so the manager does not claim that it can.

- `pnpm dev`: development server; honors `PORT` (default 3000).
- `pnpm build` / `pnpm start`: build and serve `dist/index.js` and `dist/public/`.
- `pnpm db:migrate`: apply checked-in migrations. `pnpm db:push`: generate and apply new schema changes.
- `pnpm check` / `pnpm test`: types and application tests.

Start with the Webdev skill's default-template guide. Platform login, storage, payments and service contracts live in its shared references; read the relevant capability before extending its helper.

`server/_core/publicConfig.ts` exposes only named public runtime values. Private keys stay server-side. The platform serves managed `/manus-storage/` assets; the application does not register a second proxy.

Platform configuration is readable and editable through `webdev.config`. Default settings are initial values, not enforced constraints. The agent may modify the files, commands and configuration or follow the flexible guide for another stack.

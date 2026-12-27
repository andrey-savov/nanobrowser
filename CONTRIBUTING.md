# Contributing to NanobrowserPlus

Thank you for your interest in contributing to [NanobrowserPlus](https://github.com/andrey-savov/nanobrowser-plus)!

## Quick start

1. Fork and clone `https://github.com/andrey-savov/nanobrowser-plus.git`.
2. Create a branch (`git checkout -b feature-name`).
3. Make your changes and run the local verification suite below.
4. Open a pull request against `andrey-savov/nanobrowser-plus`.

## Local development

Use Node.js 24 LTS (`>=24.22.1`, see `engines` in `package.json`) and pnpm 10. The exact pnpm version is pinned in `package.json`: run `corepack enable` once, or use `corepack pnpm <script>`.

```bash
corepack enable # skip if pnpm 10 is already installed
pnpm install
pnpm dev
```

Load the repository's `dist/` folder as an unpacked extension in Chrome or Edge (`chrome://extensions` or `edge://extensions`, Developer mode, Load unpacked).

| Command                             | What it does                                                                 |
| ----------------------------------- | ---------------------------------------------------------------------------- |
| `pnpm build`                        | Production build into `dist/`                                                |
| `pnpm zip`                          | Production build, packed into `dist-zip/nanobrowserplus-<version>.zip`       |
| `pnpm type-check`                   | WXT type generation + TypeScript strict checks                               |
| `pnpm lint`                         | ESLint, including architectural import boundary rules                        |
| `node scripts/check-no-telemetry.mjs` | Verifies zero telemetry/tracking patterns and strict `fetch()` allowlisting |
| `pnpm test`                         | Vitest unit test suite                                                       |
| `pnpm prettier`                     | Format the repository with Prettier                                          |
| `pnpm install-chrome`               | Install Chrome for Testing for automated browser checks                      |
| `pnpm autorun <check>`              | Run headless browser checks against local fixture pages                      |

Before opening a pull request, make sure `pnpm prettier`, `pnpm lint`, `node scripts/check-no-telemetry.mjs`, `pnpm type-check`, `pnpm test`, and `pnpm build` pass. CI runs these checks along with Semgrep privacy rules, CodeQL analysis, and Dependency Review.

[AGENTS.md](AGENTS.md) describes the architecture, fixed design invariants, and working rules. Read it before making larger changes.

### Dependencies

When proposing a dependency addition or update:

- Change `dependencies` / `devDependencies` in `package.json` and commit the `pnpm-lock.yaml` written by `pnpm install`.
- For any new runtime dependency, add its name, licence, and repository URL to `src/options/licences.ts` (**Settings → About**); a unit test enforces exact parity with `package.json`.
- Never add telemetry, analytics, or tracking packages.

## Reporting bugs & suggesting enhancements

- Open issues in [andrey-savov/nanobrowser-plus/issues](https://github.com/andrey-savov/nanobrowser-plus/issues) (not in the upstream `nanobrowser/nanobrowser` repository).
- Include steps to reproduce, your OS, browser version, NanobrowserPlus version, provider/model, and screenshots if helpful.
- Never include API keys, passwords, or secrets.

## Code contribution guidelines

1. Follow the existing Prettier and ESLint rules.
2. Keep each pull request focused on one change.
3. Add unit tests for pure functions, and a fixture page/scenario for browser-control changes.
4. Write clear commit messages in the imperative present tense ("Add feature", not "Added feature").
5. Update `README.md`, `PRIVACY.md`, `SECURITY.md`, or `AGENTS.md` in the same pull request whenever your change affects documented behavior.

## Security

Do not report security vulnerabilities in public issues. See [SECURITY.md](SECURITY.md).

## License

NanobrowserPlus is a fork of [nanobrowser/nanobrowser](https://github.com/nanobrowser/nanobrowser) and is licensed under the [Apache License 2.0](LICENSE). By contributing, you agree that your contributions are licensed under Apache-2.0.

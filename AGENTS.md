# AGENTS.md — red5-truetime-meetings

TrueTime Meetings: video conferencing app built with React, MUI and Red5 Pro (Vite).
See [README.md](README.md) for an overview and the docs index; settings are in
[docs/configuration.md](docs/configuration.md) and the code structure in [docs/architecture.md](docs/architecture.md).
Update the docs when a change affects a feature, a setting or the API the app uses.

The end-user guide (joining, the meeting screen, effects, recording, hosting, in-meeting troubleshooting) lives on
the [Red5 documentation site](https://www.red5.net/docs/red5-cloud/users-guide/truetime-meetings/), not in this repo. Its source is in the `red5pro-docs` repository under
`website/docs/red5-cloud/users-guide/truetime-meetings/`. When a change affects what users see or do, update it
there. Technical docs (settings, deployment, architecture, the config service) stay in this repo.

## Use truetime-ui; don't build UI locally

The theme, design tokens, brand font and shared components come from the shared library
[`truetime-ui`](https://github.com/red5pro/truetime-ui), installed from GitHub
(`"truetime-ui": "github:red5pro/truetime-ui#epic/BOSTON"`). Its exports are listed in
[../truetime-ui/README.md](../truetime-ui/README.md).

This app predates the library and still has many local components in `src/Components/`. They are
being moved into `truetime-ui` over time (`DeviceSelector`, `Spinner` (was `CustomSpinner`) and
`ControlButton` (was `CustomizedBtn`) already are). New work should follow that direction, not add
to the local set.

Before writing any UI:

1. **Check `truetime-ui` first** (`../truetime-ui/src/index.ts`). Use what's there:
   `Button`, `Input`, `PasswordInput`, `FormField`, `Label`, `Checkbox`, `Card`, `Heading`, `Text`,
   `Alert`, `Spinner`, `StatusBadge`, `VideoTile`, `ChatPanel`, `DeviceSelector`, `ControlButton`,
   and the helpers `themeColors(theme)` / `focusRingStyle(theme)`.
2. **If it's close but missing a feature**, add a prop to the component in `truetime-ui` instead of
   wrapping or copying it here.
3. **If it doesn't exist and is generic** (could be used by Studio or another app, no meeting
   business logic), add it to `truetime-ui` following its [AGENTS.md](../truetime-ui/AGENTS.md),
   then import it here.
4. **Only build locally** when the component is meetings-specific composition: it wires meeting
   state, contexts, i18n or the Red5 SDK into library components. Build it from `truetime-ui`
   components, not from raw MUI equivalents of them.

Rules:

- Don't create new local generic components (buttons, inputs, spinners, cards, badges, video
  tiles, chat panels). Don't revive the moved ones as local copies.
- `src/Components/CustomizedBtn.tsx` is a re-export of `ControlButton` under the old names; keep
  it as a re-export, and prefer importing `ControlButton` from `truetime-ui` in new code.
- When you substantially touch a local component that has a `truetime-ui` equivalent, switch it to
  the library one. If a local component is generic and not yet in the library, consider moving it
  there (strip app logic into props, add a test, export it, then import it back here).
- No hard-coded colors, radii or shadows. Use `themeColors(theme)`, `theme.palette.themeColor[n]`
  or the exported tokens (`shadows`, `radii`, …). New tokens go in `truetime-ui`.
- Fonts and the logo come from `truetime-ui/fonts.css` and `truetime-ui/assets/*`.
- The app is wrapped in `TrueTimeThemeProvider` in `src/App.tsx`. Don't add another theme provider
  or `CssBaseline`.
- User-facing strings still go through i18n here; pass translated text into library components as
  props.

## Working across both repos

Library changes are made and committed in the truetime-ui repo, not here. To read its source or
change it, clone it next to this repo:
`git clone https://github.com/red5pro/truetime-ui.git ../truetime-ui`.

To try unpushed library changes in this app:

```bash
(cd ../truetime-ui && npm install && npm run build)
npm run ui:sync      # install ../truetime-ui (not saved) and clear Vite's pre-bundle cache
# then restart `npm run dev`
```

A plain `npm install` goes back to the GitHub version. Once the library change is pushed, run
`npm update truetime-ui` (or bump the tag) so `package-lock.json` points at the new commit.

Each epic has a branch of the same name in truetime-ui, and Studio and Meetings both depend on it
(`#epic/BOSTON` now), so the apps on one epic use the same library. When an epic starts, create its
branch in truetime-ui and point both apps at it:
`npm install "truetime-ui@github:red5pro/truetime-ui#epic/<NAME>"`.

Never edit files under `node_modules/truetime-ui`.

## Layout

- `src/pages/` — route pages (Home, Login, Lobby, Meeting, …)
- `src/Components/` — app components (legacy; see above)
- `src/contexts/`, `src/hooks/`, `src/utils/`, `src/constants/`, `src/types/`
- `src/i18n/` — translations
- `src/styles/themeUtil.ts` — app-level style helpers built on library tokens

## Commands

```bash
npm run dev
npm test
npm run lint && npm run format:check
npm run build
```

Run tests and lint before finishing a change.

## Commits and pull requests

- Branch from the current epic branch (`epic/<NAME>`, now `epic/BOSTON`, the default branch) as `<TICKET>`
  or `feature/<TICKET>`, and open the pull request against it.
- Commit subjects: imperative, capitalized, no trailing period, about 72 characters. Add a body when the change
  is not obvious: what changed and why. Keep commits focused; never stage generated output (`dist/`,
  `coverage/`, `public/build-info.json`, `public/noise-suppression/`).
- Pull request title: ticket key first, e.g. `TTS-123: Show the whole camera frame`. Fill the sections of
  `.github/pull_request_template.md`.
- Epic branches are protected: one approval from someone else, resolved review threads and passing checks.
  Label an emergency fix `hotfix`; it still needs the review.

## Checks

Every pull request runs `.github/workflows/pr-checks.yml` (`Root Repository Checks`, `Config Service Checks`:
build, lint, tests), `ci.yml` (`ci-shellcheck`, `ci-yaml`, `ci-actionlint`) and `sast.yml` (`sast-trivy`,
`sast-gitleaks`). Job names are referenced by branch rules: do not rename them.

## Security

- Never commit secrets: `.env*` files with real values, `public/config.json`, `config-service/config.json`,
  admin or conference tokens, AWS, PubNub, TURN or Google OAuth credentials. Docs and examples use
  placeholders such as `your-admin-token`.
- `sast-gitleaks` scans the commits of each pull request and fails it on a secret. A committed secret must be
  rotated; deleting it does not remove it from history.
- `sast-trivy` fails on HIGH/CRITICAL vulnerabilities, Dockerfile misconfigurations and secrets. Fix or upgrade
  first; an accepted finding goes in `.trivyignore.yaml` with a `statement` saying why.

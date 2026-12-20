# Contributing

## Changes

`main` is protected: every change goes through a pull request, and the CI checks (`check (22)` and
`check (24)`: typecheck, lint, tests, build, package contents) must pass before it merges.

1. Branch from an up-to-date `main`.
2. Keep tests and docs in English, and add an entry to `CHANGELOG.md`.
3. Run `npm run check` locally, then open the pull request.

## Releases

The four packages (`canvas4agents`, `@canvas4agents/workspace`, `@canvas4agents/studio` and
`@canvas4agents/mcp`) are released together with one version. Nobody publishes from a laptop:

1. A pull request sets the new version in every `packages/*/package.json` (and the internal pins),
   with its `CHANGELOG.md` entry. Merge it.
2. Publish a GitHub release whose tag is `v<version>` (for example `v0.3.0-alpha.17`) on `main`.
3. The `Release` workflow checks that the tag is on `main` and matches every package version, runs
   the checks, and publishes with npm trusted publishing (no token; provenance attached).

Before 1.0 every release, alphas included, gets the `latest` dist-tag. From 1.0 on, a prerelease
such as `1.1.0-beta.0` gets its own dist-tag (`beta`) and `latest` stays on the last stable one.

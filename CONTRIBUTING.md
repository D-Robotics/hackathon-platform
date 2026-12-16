# Contributing

Discuss major changes in an issue first. Use [private reporting](SECURITY.md) for security issues. Follow the [local setup](README.md) and create a focused branch.

Keep provider code, credentials, participant data and event branding outside the repository. Use synthetic fixtures. Preserve event boundaries, permission checks and published result settings. Document configuration changes and include a regression test for fixes.

Run these checks from the repository root after installing dependencies.

```sh
(cd services/junction/backend && npm test && npm audit --omit=dev --audit-level=high)
(cd services/web && npm test && npm run build && npm audit --omit=dev --audit-level=high)
```

Run database integration tests only against disposable test databases. They may drop collections or entire databases.

In your pull request, describe the behavior, test results, migration and rollback implications. Add screenshots for UI changes with synthetic data. Keep copyright notices and record significant changes with dates. Submit only work you have the right to license under the project's AGPL-3.0 terms.

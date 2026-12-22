# Security

## Reporting

Please report suspected vulnerabilities through GitHub's private security advisory
for this repository. Do not open a public issue containing credentials, personal
data, or exploit details.

## Scope and operating model

- The desktop bridges drive local applications through their DevTools ports.
  While a debugging port is open, any local process can control that app. Bind
  it to localhost only, close it when not in use, and never expose it to a
  network.
- `ask_acp`, `ask_dsh`, and ACP profiles may auto-approve permission requests
  when configured with `permission: allow` or `approve_permissions: true`.
  Use those defaults only with agents you trust.
- Never commit real `cordis.patch.yml`, MCP config, `.env`, cookies, tokens,
  or session exports. Use the placeholders in `examples/configs/` and keep
  local overrides untracked.
- Run `node scripts/check-public-safe.mjs` before publishing. It is a
  deterministic backstop, not a complete security audit.

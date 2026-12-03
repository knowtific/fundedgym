# Security

## Reporting a problem

Please report security problems privately, not in a public issue: on GitHub open the
**Security** tab of [knowtific/fundedgym](https://github.com/knowtific/fundedgym/security) and
choose **Report a vulnerability**. Include what you did, what happened, and the version you
run (the image tag, or `docker inspect --format '{{index .Config.Labels "org.opencontainers.image.version"}}' fundedgym`).

We reply as soon as we can. Fixes go into a new release, and the advisory credits you
unless you ask us not to.

## Supported versions

Only the latest release gets security fixes. Upgrade with `docker compose pull && docker compose up -d`.

## What FundedGym is built to protect

FundedGym is a self-hosted, single-user app. Its job is to keep your market data and your
Databento key away from anyone who should not have them:

- A password is required whenever the server listens on the network, at least 8 characters, and
  repeated wrong guesses are locked out.
- Other websites cannot make your browser change anything in FundedGym (cross-site request
  refusal), and cannot reach a password-less local install through DNS rebinding.
- File names, symbols and ids from requests are checked before they become file paths.
- Your Databento key is stored with owner-only permissions and is only ever sent to Databento.

Out of scope: someone who already knows your password, or has access to the computer or the
`data` folder. If you publish FundedGym on the internet, put it behind HTTPS (a reverse proxy) or a VPN.

Details: [Configuration → Security](https://knowtific.github.io/fundedgym/docs/configuration#security).

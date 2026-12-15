# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes.

What the integration handles:

- **Network**: it only sends HTTP requests to the address entered in its
  configuration, on the local network: GET requests to read the Manager, and
  on a Manager flex one POST to its login form. A Manager that redirects to
  HTTPS is followed, and its self-signed certificate is accepted (there is no
  CA to check it against): the password then travels to the address the user
  entered.
- **Secrets**: the password of the local web interface of a Manager flex. It
  stays in the configuration kept by Gladys, is sent only to the Manager, and
  never appears in a log line, an error message, a status message or `/data`.
  The session cookie lives in memory only. Credentials typed in the address
  are dropped before any request or log line.
- **`/data`**: two small JSON files, the inventory of the installation
  (generation, Kiwigrid identifiers or serial number, address of the Manager)
  and the baseline of the production of the day.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)),
and the Solarwatt devices and their firmware.

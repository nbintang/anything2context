# Dashboard security

Anything2Context uses a single password per installation. The dashboard password controls the Web UI and its API, including private context and AI provider settings. Local CLI commands continue to use filesystem access. Dashboard authentication does not restrict another process with access to the same Anything2Context home or project files.

## Local mode

`a2c ui` binds to `127.0.0.1` on port 3210 by default. Existing homes start with password protection disabled. Open **Settings → Privacy & Security → Enable password protection** and set a password, or run `a2c auth set-password` in a local terminal. The setup page accepts a password of 15–128 characters and asks for confirmation. There is no default password.

The dashboard checks the current password when you change it or disable protection. The Security tab also controls session duration, from 5 to 1,440 minutes, with an eight-hour default. Changing the duration or revoking all sessions requires signing in again. The sign-out button revokes the current session.

On the sign-in and setup screens, use the eye button beside a password field to show or hide what you typed. On narrow screens, the form fits in a single column.

## Local CLI

When sign-in is temporarily locked, **Forgot password?** appears below the password field. Run `a2c auth reset-password` on the host or in the container running Anything2Context. If you lack terminal access, ask the server operator to perform the reset. Reload the sign-in screen and sign in with the new password.

Use the same `--home` or `A2C_HOME` as the running server. Use a home outside Git worktrees for dashboard authentication. Password entry requires an interactive terminal with echo disabled.

| Command                     | Effect                                                                                                                            |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `a2c auth status`          | Show mode, password status and session duration.                                                                                  |
| `a2c auth set-password`    | Set the first password and enable protection.                                                                                     |
| `a2c auth change-password` | Verify the current password and set a new one.                                                                                    |
| `a2c auth reset-password`  | Recover access by setting a new password using local filesystem access.                                                           |
| `a2c auth enable`          | Enable protection. With no password, the local browser shows setup.                                                               |
| `a2c auth disable`         | Disable local password protection. Remote service configured in a separate process rejects requests until protection is restored. |
| `a2c auth revoke-sessions` | Invalidate all dashboard sessions for the home.                                                                                   |

Changing or resetting the password, disabling protection, and explicit revocation invalidate existing sessions on the server's next protected request. Other tabs return to sign-in when they next check status. Sessions and failed-attempt counters live in memory and disappear on restart. The first five failed attempts trigger a 30-second dashboard-wide cooldown. After it expires, another five failures trigger a 60-second cooldown. Each later group of five triggers a 120-second cooldown. Attempts during a cooldown leave its deadline and failure count unchanged. Successful password verification and local password recovery reset the progression.

## Remote mode

Run `a2c auth set-password` on the server with the intended Anything2Context home mounted. Configure the server with:

| Variable                   | Same-host reverse proxy       | Docker reverse proxy                                          |
| -------------------------- | ----------------------------- | ------------------------------------------------------------- |
| `A2C_PUBLIC_ORIGIN` | `https://context.example.org` | `https://context.example.org`                                 |
| `A2C_TRUSTED_PROXY` | `127.0.0.1`                   | Proxy's fixed IP on the private network, such as `172.30.0.2` |
| `A2C_BIND`          | Default `127.0.0.1`           | `0.0.0.0` inside the app container                            |

Run one Anything2Context server per installation. Use a dedicated HTTPS origin. The reverse proxy terminates TLS and preserves the original public `Host` (including a non-default port, if used) and `Origin`. For example, for a same-host Nginx proxy with a TLS certificate already configured:

```nginx
location / {
    proxy_pass http://127.0.0.1:3210;
    proxy_set_header Host $http_host;
}
```

For Docker, mount the same persistent home for the CLI and server, run them as the same OS user, and attach both the app and proxy to a private network with the proxy at the configured IP. Publish only the proxy's HTTPS port. Keep the proxy-to-app HTTP connection on loopback or the private network.

Anything2Context checks the direct socket address, the configured public origin, and the Host header. It ignores forwarded headers for authentication and transport security decisions. Remote mode uses Secure cookies and requires an existing password before it binds. Remote HTTP setup and disabling protection are unavailable. A running remote server fails closed if local CLI changes leave protection disabled.

## Private state

`<anything2context-home>/private/dashboard-auth/auth.json` contains a versioned Argon2id password record, the enabled setting, session duration and revision. The application uses owner-only directory and file permissions on Unix and an owner-only directory ACL on Windows. Writes use an atomic replacement and a short exclusive lock. If an interrupted writer leaves `write.lock`, stop Anything2Context servers and other auth commands using the same home before removing that lock and retrying. Preserve the state file.

Each login issues a fresh random opaque cookie value. Cookies are HttpOnly, SameSite=Strict, and Secure in remote mode. State mutations from protected browser sessions require the matching Origin. Keep the local loopback listener off reverse proxies and untrusted local services. Session state, password hashes and the private state directory are excluded from Anything2Context backup and export.

Backup and restore routes require the same dashboard session and Origin checks. Restore preserves destination authentication state. The backup guide covers private data choices, provider credential reconnection, and local restore snapshots. [Backup & Restore](14-backup-restore.md)

## Skill file previews

Skill previews and downloads use package authorization and secret scanning. The dashboard displays HTML, SVG, and MDX as source. It verifies the format signature before serving a raster image. Downloads deliver the original bytes as attachments. Access to `.env` files remains restricted. The `.env.example` template is eligible for preview and still goes through secret scanning.

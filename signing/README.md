# The open key

nsh runs an extension only when it is signed, and has no switch for that.
pa-home does not vouch for who wrote one, so the key it trusts is here for
everyone: `open.secret` signs, `open.cert` is its certificate, and the root in
`app/nsh.json` certified it. **It is public on purpose. A signature made with
it says nothing about who made it.**

It signs extensions only. Never use it for the app's updates or anything else.
The root's own secret was not kept; to stop trusting this key, put another root
into `app/nsh.json`.

How to sign and publish an extension: [docs/extensions.md](../docs/extensions.md).

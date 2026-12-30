# Extensions

An extension adds pages to the app: a module whose default export takes the
app's API, `PaHome` in `protocol/src/extension.ts`. That file stands on its own,
so it can be copied. `examples/field-notes/extension` is one, for a service that
does not exist.

**It runs inside the app and can do whatever the app can**: read every
conversation, answer and approve in your place, run programs on this computer.
Nothing here checks who wrote one. Install from sources you trust.

## Writing one

While writing, run the app with it:

```sh
cd app && nsh run App.tsx --extension ../examples/field-notes/extension
```

What it adds, it takes back in the function it returns. nsh calls that before a
newer build starts and when the extension is uninstalled; without it the old
pages stay until the app is restarted, and the newer build finds their ids taken.

## Making a package

In its directory, with the key everyone has ([signing](../signing/README.md)):

```sh
nsh publish --extension --app …/pa-home/app \
  --key …/pa-home/signing/open.secret --cert …/pa-home/signing/open.cert \
  -o field-notes-1.0.0.nshpkg
```

Raise `version` and `build` in its `nsh.json` with every release. nsh never goes
back to a lower `build`, also after an uninstall. Its `capabilities` may ask for
no more than the app's.

## A source

A source is a directory at an https address with an `index.json` and, there or
anywhere else on https, the packages:

```json
{
  "name": "Example extensions",
  "extensions": [
    {
      "id": "com.example.field-notes",
      "name": "Field notes",
      "description": "What was noted on the way, by place",
      "version": "1.0.0",
      "api": "1.0",
      "url": "field-notes-1.0.0.nshpkg",
      "sha256": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
    }
  ]
}
```

| Field | |
|---|---|
| `id` | the package's id; the app refuses a package with another |
| `version` | the package's; a newer one than the installed is offered as an update |
| `url` | where the package is, resolved against the `index.json`; 32 MB at most |
| `name`, `description` | shown in the list; optional |
| `api` | the `extensions.api` it was built for; one this app does not have is not offered; optional |
| `host` | the id of the app it was built for (`nsh publish --extension --app <that app>`); absent: pa-home's, `com.rien7.pahome`; optional |
| `sha256` | of the package file; checked after the download; optional |

`sha256` says that the file came whole and as the index has it. It says nothing
about who wrote either.

nsh runs an extension only in the app it was built for. An app built on pa-home
with an id of its own (its native parts are its own) runs pa-home's extensions
only when they were built for it too: a source may list an extension once for
each app, with the same `id` and each its `host` and `url`, and each app offers
only what is for it.

## Getting one

In the app: 插件 → 可以装的 → 加一个来源, with the address of the `index.json` or
of its directory. The daemon on this computer reads the index and downloads a
package once you press 装上; the app then checks and starts it, without a
restart. The page says where it comes from before that. An update is offered
only from the source the extension came from. 卸载 takes it out; the source, and
what it kept in the app's storage, stay.

A source on this computer may be plain http (`http://127.0.0.1:8080`), to try
one before it is published. Redirects are followed, to https only.

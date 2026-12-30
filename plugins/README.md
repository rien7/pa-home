# Plugins

Plugins for pa-home, and `index.json`, which makes this directory a source: on
the 插件 page, add

```
https://raw.githubusercontent.com/rien7/pa-home/main/plugins/index.json
```

| Plugin | What it does |
| --- | --- |
| [lody](lody/README.md) | Hands work to Lody sessions; the agent is told when one is done. |

Each is a directory with a `plugin.json` ([docs/plugins.md](../docs/plugins.md)).
After changing one, run `bun scripts/plugins-index.ts`; `bun run check` fails
while `index.json` is not as the plugins are.

// A test entry: 设置 of a computer whose daemon takes updates, as the storage's
// `how` says (`newer`, `failed`, `latest`, `none`: it takes none). Updating it
// begins the download; looking finds 1.19.0.
import { mount, Storage } from "nsh";

import type { Snapshot, UpdateView } from "../../protocol/src/index.ts";
import { usual } from "../data/fixture";
import { Recorded } from "./recorded";

const newer = { version: "1.19.0", notes: "提醒可以按周重复了" };
const views: Record<string, UpdateView | undefined> = {
  newer: { by: "self", newer, lookedAt: usual.now - 60_000 },
  failed: { by: "self", newer, lookedAt: usual.now - 60_000, failed: { at: usual.now - 30_000, step: "putting", detail: "/opt cannot be written" } },
  latest: { by: "app", lookedAt: usual.now - 60_000 },
  none: undefined,
};
const withUpdate = (s: Snapshot, update: UpdateView | undefined): Snapshot => {
  const { update: _, ...host } = s.host;
  return { ...s, host: update ? { ...host, update } : host };
};

void Storage.getItem("how").then((how) => {
  mount(() => (
    <Recorded
      snapshot={withUpdate(usual, views[how ?? "newer"])}
      apply={(c, s) => {
        const u = s.host.update!;
        if (c.kind === "update_install") return { snapshot: withUpdate(s, { by: u.by, ...(u.newer ? { newer: u.newer } : {}), doing: { step: "getting", since: s.now, share: 0.25 } }) };
        if (c.kind === "update_look") return { snapshot: withUpdate(s, { by: u.by, newer, lookedAt: s.now }) };
        return {};
      }}
    />
  ));
});

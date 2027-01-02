// A test entry: 工作 PA is answering in the owner's chat.
import { mount } from "nsh";

import { usual } from "../data/fixture";
import { Recorded } from "./recorded";

const busy = { ...usual, agents: usual.agents.map((a) => (a.id === "work" && a.turn ? { ...a, turn: { ...a.turn, focus: ["chat"] } } : a)) };

mount(() => <Recorded snapshot={busy} />);

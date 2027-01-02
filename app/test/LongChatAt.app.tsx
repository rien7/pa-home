// A test entry: a long chat, opened at a message far back.
import { mount } from "nsh";

import { LongChat } from "./longchat";

mount(() => <LongChat at={20} />);

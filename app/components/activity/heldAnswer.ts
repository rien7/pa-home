// The hold before an answer is sent. Answering starts a countdown (5 s by
// default) during which the card shows 撤回; undoing reopens it with a line
// saying what was taken back; when the hold runs out the host's `send` gets the
// answer, and the host reports what became of it through `settle`. Nothing
// reaches the agent before the hold ends, so undo needs no protocol.
// Whoever leaves within the hold has sent nothing, unlike with `heldChange`:
// an answer may allow something, and unsent it does no harm, as the question
// is still there, waiting.
import { cleanup, signal } from "nsh";

import { type AskAnswer, type AskOption } from "./AskCard";

export function heldAnswer(opts: { send: (option: AskOption, settle: (a: AskAnswer) => void) => void; hold?: number; refused?: (option: AskOption) => boolean }) {
  const hold = opts.hold ?? 5;
  const answer = signal<AskAnswer | undefined>(undefined);
  const note = signal<string | undefined>(undefined);
  let timer: number | undefined;
  const stop = () => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  };
  cleanup(stop);

  const onAnswer = (option: AskOption) => {
    stop();
    note.set(undefined);
    const started = Date.now();
    const refused = opts.refused ? opts.refused(option) : !!option.stop;
    const tick = () => {
      const gone = (Date.now() - started) / 1000;
      if (gone >= hold) {
        stop();
        opts.send(option, (a) => answer.set(a));
        return;
      }
      answer.set({ state: "sending", choice: option.label, refused, left: 1 - gone / hold, seconds: Math.ceil(hold - gone) });
    };
    tick();
    timer = setInterval(tick, 100);
  };
  const onUndo = () => {
    const a = answer();
    stop();
    answer.set(undefined);
    if (a) note.set(`撤回了${a.choice.startsWith("「") ? a.choice : `「${a.choice}」`}，还没发出，可以重新选`);
  };
  return { answer, note, onAnswer, onUndo };
}

// A list that is a table while it has the room, and a list when it does not:
// by the width it is given itself, not the window's (a wide window with a
// detail pane beside the list leaves it little). It measures itself and tells
// its content; every page with columns asks here. On a phone it never is wide.
import { signal, View, windowSize } from "nsh";

import { narrow, padX, phone } from "../theme";

/** From this width on, columns; below it, lines. */
export const TABLE = 720;

/** Before it is laid out: the page's width, by what the shell leaves beside the sidebar. */
const guess = () => windowSize().width - (narrow() ? 0 : 242) - 2 * padX();

export function Fitted(props: { from?: number; children: (wide: () => boolean) => any }) {
  const width = signal<number | null>(null);
  const wide = () => !phone() && (width() ?? guess()) >= (props.from ?? TABLE);
  return (
    <View style={{ minWidth: 0 }} onLayout={(e) => width.set(e.bounds.size.width)}>
      {props.children(wide)}
    </View>
  );
}

// A text field (search, or a line to the agent): a panel's corners and a
// hairline, so it never reads as a button. Fixed width, or grows to
// fill its row; small sits beside small buttons. Enter submits. With `lines` it
// takes several, at least so many high, and grows with them; Enter is a new one.
import { signal, token } from "nsh";
import { Input } from "nsh/base";

import { type, typed } from "../theme";

export function TextField(props: {
  placeholder: string;
  width?: number;
  grow?: boolean;
  small?: boolean;
  /** Several lines: how many it shows at least. */
  lines?: number;
  /** Most characters it takes. */
  max?: number;
  /** What is typed shows as dots. */
  secret?: boolean;
  value?: string;
  label?: string;
  onChange?: (value: string) => void;
  onSubmit?: (value: string) => void;
}) {
  const tall = signal(0);
  return (
    <Input
      value={props.value}
      placeholder={props.placeholder}
      accessibilityLabel={props.label ?? props.placeholder}
      masked={props.secret}
      multiline={props.lines ? true : undefined}
      maxLength={props.max}
      onContentSizeChange={(e) => props.lines && tall.set(e.size.height)}
      returnKeyType={props.onSubmit ? "send" : undefined}
      onChange={(e) => props.onChange?.(e.value)}
      onSubmit={(e) => props.onSubmit?.(e.text)}
      style={{
        ...typed(props.small ? type.caption : type.body),
        color: token("foreground"),
        height: props.lines ? Math.max(props.lines * type.body.lineHeight, tall()) + 18 : props.small ? token("height-control-sm") : token("height-control"),
        width: props.grow ? undefined : (props.width ?? 200),
        flexGrow: props.grow ? 1 : 0,
        flexShrink: 1,
        maxWidth: "100%",
        minWidth: 0,
        paddingHorizontal: 12,
        paddingVertical: props.lines ? 8 : undefined,
        borderRadius: token("radius-row"),
        borderWidth: 1,
        borderColor: token("input"),
        backgroundColor: token("card"),
      }}
      focusVisibleStyle={{ borderColor: token("ring") }}
    />
  );
}

// A pill text field (search, or a line to the agent). Fixed width, or grows to
// fill its row; small sits beside small buttons. Enter submits.
import { token } from "nsh";
import { Input } from "nsh/base";

import { type } from "../theme";

export function TextField(props: {
  placeholder: string;
  width?: number;
  grow?: boolean;
  small?: boolean;
  /** What is typed shows as dots. */
  secret?: boolean;
  value?: string;
  label?: string;
  onChange?: (value: string) => void;
  onSubmit?: (value: string) => void;
}) {
  return (
    <Input
      value={props.value}
      placeholder={props.placeholder}
      accessibilityLabel={props.label ?? props.placeholder}
      masked={props.secret}
      returnKeyType={props.onSubmit ? "send" : undefined}
      onChange={(e) => props.onChange?.(e.value)}
      onSubmit={(e) => props.onSubmit?.(e.text)}
      style={{
        ...(props.small ? type.caption : type.body),
        color: token("foreground"),
        height: props.small ? token("height-control-sm") : token("height-control"),
        width: props.grow ? undefined : (props.width ?? 200),
        flexGrow: props.grow ? 1 : 0,
        flexShrink: 1,
        maxWidth: "100%",
        minWidth: 0,
        paddingHorizontal: 12,
        borderRadius: token("radius-pill"),
        borderWidth: 1,
        borderColor: token("input"),
        backgroundColor: token("card"),
      }}
      focusVisibleStyle={{ borderColor: token("ring") }}
    />
  );
}

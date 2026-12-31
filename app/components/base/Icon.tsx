// The icons: one family, Kubai Line's, drawn natively by kubai-icons-nsh, its
// lines 1.5pt at 16pt as every other mark here. Each plays its own small
// motion when the pointer comes over it (still when less motion is asked for).
// The plugins' marks, and the controls' own (chevron, back, check, plus,
// send's up, down to the newest): drawn, never typed as `›` or `✓`.
import { token } from "nsh";
import { ArrowDown, ArrowUp, Bell, ChartBar, Check, ChevronLeft, ChevronRight, Clock, Folder, Key, Layers, LineIcon, Link, ListChecks, Logs, MessageSquare, MoreHorizontal, NotebookText, Plus, Puzzle, Sliders, SquareTerminal, User } from "kubai-icons-nsh/line";

export type IconName = "now" | "tasks" | "reminders" | "memory" | "contacts" | "grants" | "streams" | "journal" | "runtimes" | "bridges" | "plugins" | "usage" | "settings" | "add" | "projects" | "todos" | "more" | "chevron" | "back" | "check" | "plus" | "up" | "down";

/** Each name's icon in Kubai Line. */
const icons: Record<IconName, string> = {
  now: Clock,
  tasks: Layers,
  reminders: Bell,
  memory: NotebookText,
  contacts: User,
  grants: Key,
  streams: MessageSquare,
  journal: Logs,
  runtimes: SquareTerminal,
  bridges: Link,
  plugins: Puzzle,
  usage: ChartBar,
  settings: Sliders,
  add: Plus,
  projects: Folder,
  todos: ListChecks,
  more: MoreHorizontal,
  chevron: ChevronRight,
  back: ChevronLeft,
  check: Check,
  plus: Plus,
  up: ArrowUp,
  down: ArrowDown,
};

export function Icon(props: { name: IconName; size?: number; color?: string; /** Plays its motion while true (a button around it under the pointer); left out, it follows the pointer over the icon itself. */ hover?: boolean }) {
  // 2.25 of the 24 units it is wide: 1.5pt at 16pt.
  return <LineIcon icon={icons[props.name]} size={props.size ?? 16} strokeWidth={2.25} color={props.color ?? token("foreground-secondary")} hover={props.hover} style={{ flexShrink: 0 }} />;
}

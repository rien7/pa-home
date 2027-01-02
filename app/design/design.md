# pa-home

## Product & people

- One person runs several personal agents and opens this many times a day, on desktop and phone, in Chinese first; they come to see what each agent is doing, what it needs from them and what it did (user, 2026-12-28).
- The lasting impression is a calm, precise instrument with its own character, in the family of mole.fit, laper.ai and cromma.ai, never a chat client with extra panels (user, 2026-12-28). 对话 alone reads as an IM, in bubbles (user, 2026-12-30).
- Every plugin's state must be readable, not only the agent's messages (user, 2026-12-28).

## Order

- Legibility and plugin state win over density; a quiet plugin earns space on an overview only when something in it is off (user, 2026-12-28).
- One visual vocabulary across plugins wins over the locally best picture for one plugin (user, 2026-12-28).

## Scales

- The type steps 11 / 12 / 13 / 15 / 20 / 28 run from `micro` to `display`; body is 13, reading text is 15, and only `title` and `display` are semibold (round center); a button's words are 500, a large one's 600 (user, 2026-12-31).
- Every card has one inset, 20; a row that tints on hover reaches past it by its own padding, so the text of every card starts at the same place (user, 2026-12-30).
- The radii nest: `radius` for cards, `radius-row` for rows and panels inside them, `radius-pill` for buttons and picks, and nothing else (round center). Every field is `radius-row`, so it never reads as a button (user, 2026-12-31), but for the chat's field, a surface of its own with send in it, which takes `radius-composer`, as ChatGPT's and Claude's do (user asked to follow them, 2026-12-31). A message bubble takes `radius`, with the corner toward its author 4 on the last of a run (user, 2026-12-30).
- Shadows come only from `cardShadow` (in-flow cards) and `floatShadow` (things floating over content); there is no third (round center).
- Dark mode keeps every hue and lifts the lightness, so each `*-face` still reads at 3:1 or better on its `agent-*` fill (round center).

## Never

- No serif type anywhere (user, 2026-12-28).
- No ornament without meaning: every mark is one of the shared glyphs, faces or a plugin's one micro-visualization, drawn on 1.5pt strokes (user, 2026-12-28). A chevron, a back arrow, a check and a plus are drawn `<Icon>`s too, never typed characters (user, 2026-12-31). The icons are Kubai Line's (`icon-paths.ts`), stroked to 1.5pt at 16pt like the rest, each with Kubai's own motion played once when the pointer comes over it or over the sidebar row it is in, still when less motion is asked for; drawn by the app (`icon-motion.ts`), not by kubai-icons-nsh, so nothing is built in Rust (user, 2026-12-31).
- Colour is never the only identity: an agent is its face plus its name, a status is its glyph shape (round center).
- An agent's face is who it is and what it is doing, kept apart (user, 2027-01-02). Who: its tone (blue, green, violet, teal, rose; never amber, red or grey, which are waiting, failed and offline) and its look, picked by the owner: an outline (never a circle, which is a person), a part on top, at the sides or under it, a mark on its fill, the shape and place of its eyes, and a move of its own played once when the pointer comes over it, still when less motion is asked for. The parts are drawn in the features' ink, since in the fill they are lost under 20pt, and stay whatever it is doing, grey with the rest when it is offline, so an offline agent is still told apart. What it is doing is its eyes alone: turned aside while a tool runs, half shut when parked, closed when offline; thinking is not drawn on the face, the chat's typing dots say it is answering. A new agent gets the tone and the part on top that fewest have.
- No KPI tiles, dropdown selects or charts with axes on an overview (round center).

## Composition

- Overviews sort by tense, in this order: 进行中, 等你, 接下来, 刚才, 有空看看 (round center).
- Every overview entry has the same shape, `<Entry>`: a lead (a glyph or face), the text, then the source plugin's `<Icon>`, plus the agent's `<Face>` when the scope is all agents (round center). A card whose head already names its one source (进行中, 即将, 最近 on an agent's page) leaves the icon out, and where something is to be done with an entry its `<Action go>` takes that place at the row's end (user, 2026-12-31). A time is never a column of its own: it is said small at the end of the first line, after a message's author, or first in a row's second line (user, 2026-12-30).
- One `primary` `<Button>` per block, and it only appears on the first open `<AskCard>`, moving down as asks are answered; the rest are secondary or ghost (round center).
- An answer is held 5 seconds before it is sent (`heldAnswer`), with 撤回; after that it is final, and only a lasting grant can be taken back, with 收回 (round center).
- An answered `<AskCard>` collapses in place and stays until the page is next opened, so the list never jumps; the 等你 counts drop at once; next time it reads in 刚才 as an `<Entry>` with 你答：and what came of it (round center).
- An answer in the person's own words is held and undone like any other, and an undo keeps the words in the field (round center).
- Undo, never a confirm dialog: no answer asks "are you sure" (round center).
- An ask that stops a task also shows on that task's page, above its plan; an answer given there is the same answer (round center).
- Every screen reads one moment of the whole state (a `Scene`: clock, live state, journal, asks, answers, tasks and their books), so counts, the day rail, lanes and a task's log never disagree across screens; frames switch moments with the `moment` param (round center).
- Workers are numbered per agent among the tasks still under way, in task order; a task that ended frees its number (round center).
- Contacts, grants, memory and streams stay off the overview unless something is off (user, 2026-12-28).
- The overview shows agents as one `<AgentCard>` each when there are one or two, an `<AgentRoster>` on one shared day axis past two, and `<AgentBrief>`s on a phone (round center).
- An offline agent keeps its last known state with every live tone turned plain, so nothing reads as running (round center).
- Each plugin has one micro-visualization, a `status/` component reused in the same form wherever that plugin appears: tasks `<Lanes>` and `<Steps>`, contacts `<Budget>` (in a list row, `<Meter>`), grants `<Expiry>`, memory `<Versions>`, the journal `<DayStrip>` with `<Meter>` lengths, an agent's day `<Rail>` (round center).
- A turn's length `<Meter>` has a paler lead: the wait before its first output (agent facts, 2026-12-29).
- A message shows how the agent's turn over it stands, once per turn at its first message, as a `<Glyph>` with an `<Action go>` to that turn; a turn's detail leads back to its messages (agent facts, 2026-12-29).
- What is off above the overview is a `<Notice>` with one way to where it is settled: a limit running out, a messenger nothing comes through (agent facts, 2026-12-29).
- A failure that came back is one row by its kind in 日志, never one per time (agent facts, 2026-12-29).
- A new measure is a `<Meter>` in a status tone before it is a new drawing; a bar with a track is a share, without one a length to compare rows (round center).
- Lists inside a card are `<Row>`s split by hairlines; lists that open something are `<ListRow>`s (round center).
- The sidebar groups its sections by how often they are opened: 现在 对话 任务 提醒 with no heading, then 它记着的, 回头看 and extensions under a heading each, and setup (插件 运行时 设置) small at its foot; wide, the page sits on the sidebar's plane as a raised sheet (`radius`, `floatShadow`), with no hairline between them; on a desktop the app draws its own title bar, so that plane runs up under the window's buttons (user, 2026-12-30).
- Wide, the agents are a strip across the window's top, beside the window's buttons on a desktop, never rows in the sidebar: each agent's face, a hairline between the agents of one computer and the next, the computer in the hint (user, 2026-12-31). It sits at the strip's right end, clear of the window's buttons by the width they take (user, 2026-12-31). A face is the way to that agent's own page, not a filter: there is no 全部, the sidebar's pages and counts are every agent's, and only the face whose page is open (or whose settings or record) is picked, with its name (user, 2026-12-31).
- An agent's own page keeps to its day: its card (with its record and its settings as two icons at its head), what waits, 进行中, 即将 and 最近 in one card, and 配置问题 only while something is off, each row with its way to where it is settled. Its settings are a page of their own: rows that say how each thing stands and lead to where it is changed, grouped 运行, 连接, 触发, 记忆与授权, and 管理 last (pause, copy, template, move, remove; 移除 the only red). Its record (记录) is the agent's turns and what the owner did to it as one timeline, with its numbers (统计) beside (user, 2026-12-31).
- How many computers the app follows decides what is said of them. Only this one: none is named, and nothing under an agent says where it runs. A phone's only one: named where its link is said, never 这台电脑 or daemon. Several: the computer is a heading over what is its (the strip's hairline and hint, 现在's roster, 装好的插件), never a suffix on each name; only a project named in a sentence keeps its computer, as each has its own 我 (user, 2026-12-31).
- Where an agent runs is the computer its daemon is on, by the name given it in 电脑; it is no setting of the agent's (user, 2026-12-31).
- A page about one computer (运行时, 备份, 诊断, and the lower part of 设置, 每台电脑自己的) picks it at its top, with 哪台电脑, where there are several. A new agent picks its computer first; what it can start from and run on is that one's (user, 2026-12-31).
- What is the owner's own (what they are called, their zone and language, when they are told) is set once at the top of 设置 and holds on every computer; no computer holds it, the newest is copied to the others (`mine.ts`) (user, 2026-12-31).
- A computer out of reach is said once over every page, by name, with the way to 电脑; the sidebar's foot says how many are followed and opens 电脑 too (user, 2026-12-31).
- 对话 is bubbles. The near side (right) is ours: you in your chat, your agent where it speaks for you; the far side is the others. The agent's bubbles are in its own tone fill, yours and other people's white or grey with a hairline. A run (one author, within five minutes) is 2pt apart with one tail and one face; one line under it says the time, the messenger (in your chat only), and the turn with the way to it. An ask is answered in its card under the message that asked. Only your chat has a field, with + beside it to give files: picked files wait above it as chips (how each is going, 移除) and go with the next message. The others say they are read here, with the way to your chat (user, 2026-12-30). It moves as ChatGPT and Claude do, on a desktop and a phone alike (user, 2026-12-31): the messages sit in one reading column (`width-thread`) and scroll under the field, which floats at the foot; the field grows with the words; on a desktop Return sends and Shift+Return breaks the line, on a phone Return breaks the line; send is a round ink button with the arrow up, grey and still until there is something to send; what you say shows at once, faded and 正在送…, and what comes after the thread was shown rises into place; at the newest the thread follows what comes, scrolled up it stays and a round button leads down, saying how many came; under the pointer a message offers 复制, on a phone a held one the system's menu; an agent's markdown is drawn; the list says 正在回复… where an agent is answering and splits by day when there is more than one (user, 2026-12-31).
- Who a conversation is with is drawn as them: your chat as the agent's face, a person as their mark, a group as its initial on a darker circle with people in the corner (user, 2026-12-30).
- A list with columns is a table while it is given 720pt itself, and lines when it is given less, whatever the window's width (a detail pane beside it counts): `<Fitted>` measures it, and no page asks the window. As lines: the name and, small at the end of that line, when; then what it is doing; then who (a 14pt face), where and how far as one sentence. One thing at most ends the row (user, 2026-12-30).
- In a desktop window below 720pt the sidebar becomes the top bar and columns stack, and a list and its detail take turns, joined by `<Back>` (round center). In the app's own title bar it starts past the window's buttons, and the agents to pick from sit at its right end (user, 2026-12-31).
- On a phone the app is the system's: five tabs at the bottom (现在 对话 任务 提醒 更多, the rest of the sidebar behind 更多 in its groups), each a stack of screens with a big title, back by swiping, no tab bar over what was pushed (`<PhoneShell>`, `<PhoneScreen>`) (user, 2026-12-30). Nothing picks whose things are shown: an agent's card on 现在 opens its page over 现在 (user, 2026-12-31).
- On a phone nothing small is pressed in a list: a row is at least 52pt, opens from edge to edge and says so with a chevron, and what is to be done with it is on its own screen, as whole-width buttons at the foot (`<ActRow>`, `<ItemRow>`, `<Page foot>`); no card is put in another (user, 2026-12-30).
- 插件 lists each agent's plugins as rows that open, one page per plugin, with what waits for the owner as a tag at the row's end (要填 N 项, 要登录). The page has 怎么样了, 要给它的值, 怎么用 and, for a server, 连接. Its values are one table: a row per value, a column for 平时 and one for each project it hangs on, so what a project is given alone is given here; the project's page only leads here. One value is changed at a time, in a panel under the table. How it is asked and where it is private take effect when picked. Changing a server's connection says what an address on another site loses before it is saved (user, 2026-12-31).
- Where the system draws a bar, the app does not; only a browser, which has none, gets them drawn (`DrawnBars`), without the look of glass (user, 2026-12-30).
- What floats over content (the chat's field, the way down to the newest) is the system's Liquid Glass where it draws one (iOS and macOS 26, Android 13), a blurred see-through card on Apple's systems before that, and a plain card with `floatShadow` elsewhere, the web included (`glass()`); the messages fade out under it unless the system's glass gives the edge itself (user, 2026-12-31).

## Controls

Each kind of control has its own look, so none is taken for another; no accent colour, the ink and greys stay (user, 2026-12-31).

- A command is a `<Button>`, a pill on one ladder of fill: primary (ink) is the block's one commit; secondary (grey wash) an ordinary action; ghost (ink words, a wash on hover, a ring on focus) a quiet one; danger red words. Words that only look like a link are for addresses alone (user, 2026-12-31).
- Small commands in a row or under a line are `<Action>`s, ghosts 24pt high; the ones for one thing stand in one `<Actions>` toolbar, its last words on the row's edge; a page head's are small `<Button>`s in `<Actions buttons>` (user, 2026-12-31).
- What leads somewhere says so: an `<Action go>` or `<Button go>` ends in a chevron, a way back starts with one (`lead="back"`), and what makes a new thing starts with a plus (user, 2026-12-31).
- A commit stands with 取消 beside it, a secondary button; never 算了, never words alone (user, 2026-12-31).
- One of a few, all in view, is `<Choices>`: pills on the card, the picked one outlined in ink and bold. Several at once is `<Toggles>`, with a drawn check. Ways to look at one list are `<Views>`, tabs underlined. A setting that is on or off at once is a `<Switch>`; one that goes with a form a `<Checkbox>` (user, 2026-12-31).
- A tag is a dot and small words, never a pill, so it is not pressed (user, 2026-12-31).
- A row that opens something ends in a chevron everywhere, and on a desktop washes on hover past the card's text edge by its own padding (user, 2026-12-31).
- Small words about a thing are `<Meta>`, a field's or a group's name `<Label>`; a screen does not pick a grey for itself (user, 2026-12-31).
- Focus is a 2pt ring outside the control, the same on every one (user, 2026-12-31).

## Words

- Say 等你, not 待处理; 授权, not 权限; a duration says 已经 N 秒, never a raw timestamp diff (round center).
- 这台电脑 is only the device the app runs on. Where an agent's things are kept or run is 它所在的电脑 or agent 所在的电脑, never daemon 那台电脑 (user, 2026-12-31).
- Names and labels (sections, card heads, buttons, setting rows and their values) are neutral and objective, never spoken: 进行中, 设置, 配置问题, 即将, 最近, not 它跟你说的, 有空看看, 它的设置, 刚才; the spoken labels the app still has (它记着的, 回头看, 有空看看, 刚才, 它的设置) are being moved away from (user, 2026-12-31).
- A heading, section or page carries no description line under it unless that line says something its content does not (a count, a state, a fact); never a line that explains or restates what follows (输入, 步骤 stand alone, with no count and no hint) (user, 2026-12-31).

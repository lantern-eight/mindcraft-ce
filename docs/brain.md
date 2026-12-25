# Notes and goals

What a bot goes by beyond its last instruction: what you want it to know, and what it is working toward.

## Your notes for the bot

Write what the bot should always know in `.md` files, and it is part of every model's instructions:

| Folder | Who reads it |
| :--- | :--- |
| `bots/notes/` | Every bot |
| `bots/notes/<server>/` | Every bot on that server. `<server>` is the `host` setting, or `<host>_<port>` for one port of it |
| `bots/<name>/notes/` | That bot |

```markdown title="bots/notes/play.example.org/rules.md"
- No griefing, and no taking from chests with a sign on them.
- /home takes you to your bed, /spawn to the middle of town.
- The farm north of the river belongs to everyone.
```

A change is read while the bot runs. Together the notes can be 6,000 characters long; more is left out, and the log says so. `owner_notes: false` turns them off.

> [!NOTE]
> Notes are instructions. Don't paste text from strangers into them.

## Goals

In [Brain mode](agent-system.md#brain-task-and-rp) a bot works toward goals, one job at a time. `goal_keeping` (on by default) gives the Brain a tool to work on them:

- **Steps.** A goal can be planned in steps, which are ticked off as they are done.
- **Notes.** What failed and why, or where something is: the latest ten stay with the goal.
- **Waiting.** A goal can be set aside until a player is on the server, an item is in the bag, it is day or night, some minutes have passed, or someone asks for it. Waiting costs no model calls. The Brain is told when it comes, or that it did not within an hour.
- **Closing.** A goal for a number of items is closed once the bot has them and no job is under way. What it wears counts.

A goal that is neither done nor waiting is brought up again when no job works on it; see [what wakes the Brain unasked](agent-system.md#what-wakes-the-brain-unasked). Goals are saved, and restored with `load_memory`.

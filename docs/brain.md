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

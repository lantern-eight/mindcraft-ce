# Bot profiles

A profile is a JSON file, such as `andy.json`, that defines one bot:

1. The models it uses for talking, coding, vision, embedding and voice ([Models and providers](models.md)).
2. The prompts that shape its behaviour.
3. Examples that help it perform tasks.

```json title="andy.json"
{
  "name": "andy",
  "model": "andy/auto/mindcraft",
  "embedding": "andy/auto/mindcraft"
}
```

To say who the bot is, how it talks and what it likes doing, see [Companions and helpers](companions.md).

Anything not set in a profile comes from the base profile that `base_profile` in `settings.js` names (`survival`, `assistant`, `creative` or `god_mode`, in `profiles/defaults/`), then from `profiles/defaults/_default.json`. With native tools on, the main prompts come from the XML templates in `profiles/defaults/tools/` instead, and for text commands with `prompt_format: "xml"` from those in `profiles/defaults/commands/`.

> [!IMPORTANT]
> On online servers, the profile's `name` must exactly match the bot's Minecraft account name, or it will talk to itself.

## Several bots

List several profiles in `settings.js`, or pass them with `--profiles`. Each profile becomes one bot. Give each a different `name` and, on online servers, its own account.

In open chat the bot you call by name answers, or else the one you just talked with or that stands nearest ([whom it listens to](companions.md#whom-it-listens-to)). `addressing: false` leaves only whispers (`/msg <bot>`).

To have one of them lead another, name it as `lead` in the other's profile ([a helper and its lead](companions.md#a-helper-and-its-lead)).

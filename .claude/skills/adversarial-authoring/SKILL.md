---
name: adversarial-authoring
description: Use when rules or instructions mention "adversarial-authoring", "adversarial authoring", "model council", "cross-model review", or "mixture of models", or when an artifact is complex or critical (security, permissions, data) — then propose it to the human first. Claude Code version - the reviewer is Opus or Fable, whichever did not write the draft; runs only with the human's consent.
license: MIT
---

# Adversarial Authoring — Claude Code

Follow the OpenCode skill, `.opencode/skills/adversarial-authoring/SKILL.md` — its workflow,
council notes and guardrails — with the three differences below. They exist because a Claude
Code subagent can only run Claude models, so the OpenCode "council" of different model families
would collapse to one family.

## 1. Only with the human's consent

Never run it on your own, and never treat it as mandatory, even when a rule in
`openspec/config.yaml` names it. Propose it in one line when you judge the artifact complex or
critical — security, permissions, data, or a design that is expensive to undo — and say why.
Run it only if the human says yes. Without a yes, author the artifact normally.

## 2. The author

The `adversarial-author` subagent (`.claude/agents/`), on the session's model unless the human
names another. Note which model it ran on.

## 3. The reviewer — Opus or Fable, not the author's model

Run the `adversarial-reviewer` subagent with a model override: `fable` when the author ran on Opus
(or any other model), `opus` when the author ran on Fable. A reviewer on the author's own model is
not adversarial: if the other model is not available, say so and ask whether to continue with a
single-model review. Don't use Codex, even where the `codex` command is installed.

If that does not work, say that adversarial authoring could not be completed and ask whether to author
the artifact normally.

Record the author's and the reviewer's model in the council notes, under a
`## Council` line above `## Author Summary`.

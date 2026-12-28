# What Siraj gets

So that he can see how it went, and not only what came out. Put it in a folder called `delete-before-merging` at the top of
the PR's branch, in a commit of its own:

- `conversation.md`: the whole conversation, their messages and yours, word for word. Make it from this session's own
  transcript file (Claude Code keeps it under `~/.claude/projects/`), not from memory. Leave out the tools' output.
- `notes.md`: what was found, each choice and why, what they were unsure about, and what took more than one try to explain.
- `quiz.md`: each question, their answer, whether it was right, and what you explained.
- `skill-feedback.md`: what helped, what was confusing or too long, and what was missing in the skill itself.
- The explain page, the mockups and the pictures.

1. **Take out passwords, tokens, keys and real client data** from every file. Deleting the folder later does not take it out of
   Git's history, and Featherbase itself is public.
2. Show them the list of files, and push when they say yes.
3. Make this the first line of the PR's description: **Before merging: delete the folder `delete-before-merging`.**
4. Give them the link to the folder, to send to Siraj.

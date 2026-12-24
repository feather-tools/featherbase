## Decisions

### After a refusal, the page asks for the preview again and believes that

When a removal fails, the page reads a fresh preview before it says anything. The same preview means nothing was removed, and the server's reason is shown. A different one means something changed, and the new state is shown with the name box empty.

Rejected: telling the two apart by the words of the server's refusal. They would break silently when reworded, and a lost connection has no words: the removal may have gone through.

### Which records are links

Roles, jobs and Tables of other apps are links. The removed app's own Tables are plain words: a Table of an app that is switched off opens for nobody.

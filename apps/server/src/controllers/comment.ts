import type { TableController } from '../controllers'
import { checkDeletedComment, checkEditedComment, checkNewComment, settleEditedComment, settleNewComment } from '../conversation'
import { getDoc } from '../document'
import { AppError } from '../errors'
import { mentionedPeople } from '../mentions'

// UI-018: a comment's @mentions. Who is told, and how, is the conversation's (conversation.ts).

const controller: TableController = {
  table: 'Comment',
  hooks: {
    // #507: a comment is about a row, so only someone who may open that row
    // can comment on it — otherwise a mention would hand others a link to a
    // row the commenter was never shown. ref_table, ref_name and content are
    // required columns, so every comment that reaches a hook has all three.
    // #1498: Act as Undo retiring a comment the session made shows no one anything, so it needs no read of the row.
    validate: async (ctx) => {
      if (ctx.undo) return
      await getDoc(String(ctx.row.ref_table), String(ctx.row.ref_name), ctx.user)
      // Retired, it is out of the conversation as if it were deleted, so the same comments stay.
      if (ctx.old && ctx.row.retired_at && !ctx.old.retired_at) return checkDeletedComment(ctx)
      await (ctx.isNew ? checkNewComment(ctx) : checkEditedComment(ctx))
    },
    after_insert: async (ctx) => settleNewComment(ctx, [...new Set((await mentionedPeople([String(ctx.row.content)], ctx.tx)).values())]),
    on_update: async (ctx) => { if (!ctx.undo) await settleEditedComment(ctx) },
    on_trash: checkDeletedComment,
    // #1936: its replies, its tickets and a copied link go by its id.
    before_rename: () => { throw new AppError('ValidationError', 'A comment keeps its id: its replies and links go by it') },
  },
}

export default controller

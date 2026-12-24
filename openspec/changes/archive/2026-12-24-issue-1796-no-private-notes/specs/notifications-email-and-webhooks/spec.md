# Notifications, Email and Webhooks

## MODIFIED Requirements

### Requirement: Get notified when you're mentioned in a comment

Mentioning someone by name in a comment SHALL leave them an in-app
notification linking back to the row, and their unread count updates without
reloading the page. It does not when that person muted the row's
conversation.

#### Scenario: Mention someone in a comment

- **WHEN** a user mentions a teammate by name in a comment on a row
- **THEN** that teammate gets a notification about the mention

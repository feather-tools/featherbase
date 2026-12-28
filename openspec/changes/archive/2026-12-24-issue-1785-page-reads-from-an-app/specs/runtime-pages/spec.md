## ADDED Requirements

### Requirement: A page asks an installed app

A page's script SHALL be able to read from an installed app and run one of its actions, as the person looking. It SHALL be given what the app returned and nothing around it, as the app's own page is. When the app refuses, the page SHALL be given the app's words.

#### Scenario: A page shows what an app answered

```gherkin
Given an installed app that says which gifts a person can be given
And a published page "Reorder Plan" that lists the gifts the app says
When the user opens the page
Then the user sees "Apples" and "Books" among the gifts
```

#### Scenario: A page's button runs an app's action

```gherkin
Given an installed app that gives a person a gift
And a published page "Reorder Plan" with a button "Give Books" that asks the app to give them
When the user presses "Give Books"
Then the app has kept the gift
And the page shows what the app answered
```

#### Scenario: An app's refusal reaches the page

```gherkin
Given an installed app that refuses one of its gifts with the words "Not this one"
And a published page "Reorder Plan" with a button that asks the app for that gift
When the user presses the button
Then the page shows "Not this one"
```

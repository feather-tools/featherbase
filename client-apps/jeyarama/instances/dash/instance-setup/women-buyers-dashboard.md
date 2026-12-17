# Set-up step: Women Buyers Dashboard, for the women's category buyers

**When:** once, on dev first and then on production, after the checks below pass.
**Asked by:** RB, 13-Nov-2026.
**Changes no code and no manifest.** Every step is a row in Dash or a grant on MotherDuck, so it
needs no app version. Merging this file adds nothing to Dash by itself.

## What it adds

One report in Dash that opens the MotherDuck Dive "Women Buyers Dashboard", given only to the
women's category buyers.

| | |
|---|---|
| Dive id | `a9dceee6-35fc-492a-8211-ebd5c054e861` |
| Version when this was written | 49, saved 13-Nov-2026 |
| What it reads | the shares `gold`, `marts`, `silver_sap` and `silver_ptp` |

## Steps

1. **MotherDuck: let Dash's service account open the Dive.** The account named in the
   `dash.embed_service_account` setting needs the Dive shared with it and all four shares above.
   The instance's warehouse settings (`instance-settings.json`) list only `gold` and `marts`;
   `silver_sap` and `silver_ptp` are new for Dash, so check them first. Without them the report
   says "This report couldn't open".
2. **Dash: add the report row** (Admin, the `Dash report` Table).

   | Column | Value |
   |---|---|
   | Report key | `women-buyers-dashboard` |
   | Name | Women Buyers Dashboard |
   | MotherDuck Dive | `a9dceee6-35fc-492a-8211-ebd5c054e861` |
   | Filters | No filter |
   | Store key, Subcategory key, Whole store key, Month key | empty |
   | Says when drawn | off (the Dive posts no ready message) |
   | Quick view | empty |
   | Pickers in the Dive | off |

   It has to be "No filter": the buyers are head office staff, whose jobs reach no store, and
   someone who reaches nothing is offered only a given report that takes no filter
   (`reportsFor` in `client-apps/jeyarama/dash/src/server.ts`).
3. **Dash: give the report** on the Report access page, to each buyer by name: the seven buyers
   in the Dive's own buyer list ("Womens Buyer Master.xlsx" of 03-Nov-2026). Add the women's
   category head if RB confirms. Do not give it by job: that would reach every buyer of every
   category.
4. **Check on dev before production**, signed in as one buyer:
   - the report is in the sidebar and the Dive draws;
   - a person not given it does not see it;
   - the Dive's Excel exports work inside Dash's frame (not yet tried).

## What this does and does not restrict

Only the people given the report can open it. Inside it, every one of them sees every buyer's
subcategories, suppliers, purchase orders and stock: the Dive has its own buyer picker with an "All"
choice, and Dash sends a "No filter" Dive nothing about who is reading.

Limiting each buyer to their own subcategories is a separate change, not part of this step: a Dive
version that takes the buyer from Dash and hides its picker, and a Dash change that sends it. That
one changes code and needs its own issue.

## Keeping it right

- **A Dive save is a release.** Dash opens the Dive's latest saved version, so whatever its owner
  on MotherDuck saves is what the buyers see next.
- **A grant by name does not lapse** when a buyer moves category. Whoever manages report access
  takes it away on the Report access page; a buyer who leaves the company loses it with their
  account.

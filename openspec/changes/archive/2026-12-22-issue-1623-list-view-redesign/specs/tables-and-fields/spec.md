# Tables And Fields

## REMOVED Requirements

### Requirement: Choose which yes/no columns are ticked in the list

**Reason**: The owner chose that every yes/no column is ticked in the list (22-Dec-2026, #1623), so there is nothing to mark. The round tick is for a yes/no and the square box only picks rows.
**Migration**: None. The `tick_in_list` setting never reached `main`; its migration 0191 is withdrawn with it.

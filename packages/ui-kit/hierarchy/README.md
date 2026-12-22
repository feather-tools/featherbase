# Merchandise hierarchy

The one way Featherbase shows and picks from the merchandise hierarchy: **division › sub-division ›
category › subcategory**, always in that order, with the same separator (`›`) and the same words
for a missing level ("No division", "No sub-division", "No category").

Import from `@featherbase/ui-kit`, like every other part of the kit. A package's page gets the kit,
and the stylesheet that already covers this folder, from the platform at run time (ADR 0030 §4).
The platform's own code may also use the subpath `@featherbase/ui-kit/hierarchy`.

## Hierarchy path

`HierarchyPath` shows one path in full. `HierarchyGroups` shows a list under its path: once above
the list when every item shares it, otherwise one heading per path, so two subcategories with the
same name are told apart by their group. `hierarchyText` gives the same path as plain text.

```tsx
<HierarchyGroups items={subcategories} pathOf={s => s}>
  {group => <ul>{group.map(s => <li key={s.code}>{s.name}</li>)}</ul>}
</HierarchyGroups>
```

## Hierarchy picker

`HierarchyPicker` browses Division → Sub-division → Category, then lists that category's
subcategories as checkboxes (or radio buttons with `multiple={false}`). It opens at `start`, keeps
choices across categories, and reports them through `onChange`; `onNodeChange` reports the
category being looked at, for a filter that takes a whole node. `annotate` adds a line under each
subcategory, and a leaf with `disabled` can't be chosen. It is built from native selects and
inputs, so Tab, the arrow keys and Space work as they do everywhere else.

```tsx
<HierarchyPicker
  label="Subcategories to add"
  levels={levels}                      // every { division, subdivision, category }
  start={{ division: 'Women', subdivision: 'Ethnic Wear' }}
  loadLeaves={node => read('category_subcategories', node)}
  selected={chosen}
  onChange={setChosen}
  annotate={leaf => leaf.where}
/>
```

// Use the first tag as the section. Untagged rows stay in their original order.
export function byPrimaryTag(items, tagsFor) {
  const groups = new Map();
  for (const item of items) {
    const tag = tagsFor(item)[0] || '未分类';
    if (!groups.has(tag)) groups.set(tag, []);
    groups.get(tag).push(item);
  }
  return [...groups].sort(([a], [b]) =>
    a === '未分类' ? 1 : b === '未分类' ? -1 : a.localeCompare(b),
  );
}

export function matchWords(query) {
  const words = query.trim().toLowerCase().split(/\s+/);
  return (...fields) => {
    const text = fields.join(' ').toLowerCase();
    return words.every((word) => text.includes(word));
  };
}

// Retain the original workspace index for refresh, collapse and remove actions.
export function filterWorkspaces(workspaces, query, workspaceTags, projectTags) {
  const matches = matchWords(query);
  return workspaces.flatMap((workspace, index) => {
    const tags = workspaceTags?.[workspace.path] || [];
    const unique = new Map((workspace.projects || []).map((project) => [project.path, project]));
    const projects = [...unique.values()].filter((project) =>
      matches(
        workspace.name,
        ...tags,
        project.name,
        project.packageName,
        project.path,
        ...(projectTags?.[project.path] || []),
      ),
    );
    if (!projects.length && !matches(workspace.name, ...tags)) return [];
    return [{ workspace, index, projects, tags }];
  });
}

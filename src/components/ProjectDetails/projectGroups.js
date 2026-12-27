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
    const tags = fields.filter(Array.isArray).flat().join(' ').toLowerCase();
    const text = fields.flat().join(' ').toLowerCase();
    return words.every((word) =>
      word.startsWith('#') && word.length > 1 ? tags.includes(word.slice(1)) : text.includes(word),
    );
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
        tags,
        project.name,
        project.packageName,
        project.path,
        projectTags?.[project.path] || [],
      ),
    );
    if (!projects.length && !matches(workspace.name, tags)) return [];
    return [{ workspace, index, projects, tags }];
  });
}

// A project can be present in overlapping workspaces. Keep the first matching
// occurrence, and show its full path so equal names remain distinguishable.
export function paletteItems(workspaces, query, workspaceTags, projectTags, commandTags) {
  const matches = matchWords(query);
  const items = new Map();
  for (const workspace of workspaces || []) {
    for (const project of workspace.projects || []) {
      const fields = [
        workspace.name, project.name, project.packageName, project.path,
        workspaceTags?.[workspace.path] || [], projectTags?.[project.path] || [],
      ];
      const location = [workspace.name, project.path].filter(Boolean).join(' · ');
      const projectId = 'project:' + project.path;
      if (!items.has(projectId) && matches(...fields)) {
        items.set(projectId, { id: projectId, type: 'project', project, location });
      }
      for (const command of project.commands || []) {
        const id = 'command:' + project.path + ':' + command.name;
        if (items.has(id)) continue;
        const tags = commandTags?.[project.path + '::' + command.name] || [];
        if (matches(...fields, command.name, command.script, tags)) {
          items.set(id, { id, type: 'command', project, command, location });
        }
        if (items.size >= 50) break;
      }
      if (items.size >= 50) return [...items.values()].slice(0, 50);
    }
  }
  return [...items.values()];
}

export default function DebugInfoPanel({ project, sortedCommands }) {
  return (
    <div className="mt-4 rounded-xl bg-muted p-4 text-xs text-muted-foreground space-y-1 break-all">
      {project.packageName && <p>包名　{project.packageName}</p>}
      <p>缓存版本　{project._cacheVersion || '—'}</p>
      <p>缓存时间　{project._cacheTimestamp || '—'}</p>
      <p>脚本数量　{sortedCommands.length}</p>
      {['pnpm', 'yarn'].includes(project.packageManager) && (
        <p>使用 {project.packageManager} 语法自动适配命令与依赖安装</p>
      )}
    </div>
  );
}

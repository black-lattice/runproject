export default function DebugInfoPanel({ project, runtime, sortedCommands }) {
  return (
    <div className="mt-4 rounded-xl bg-muted p-4 text-xs text-muted-foreground space-y-1 break-all">
      {project.packageName && <p>包名　{project.packageName}</p>}
      <p>缓存版本　{project._cacheVersion || '—'}</p>
      <p>缓存时间　{project._cacheTimestamp || '—'}</p>
      <p>脚本数量　{sortedCommands.length}</p>
      {runtime && (
        <p>脚本命令　{runtime.environment === 'mise' && 'mise exec -- '}{runtime.packageManager} run</p>
      )}
      {runtime?.miseConfig && (
        <p>mise 配置　{runtime.miseConfig}{runtime.miseAvailable === false && ' · 未检测到 mise'}</p>
      )}
    </div>
  );
}

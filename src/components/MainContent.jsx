import { useLayoutEffect, useRef } from 'react';
import ProjectDetails from './ProjectDetails';
import ScriptRuns from './ScriptRuns';
import WelcomeScreen from './WelcomeScreen';

export default function MainContent({
  selectedProject,
  onAddWorkspace,
  runningCommands,
  onExecuteCommand,
  onStopCommand,
  onGetInstalledVersions,
}) {
  const scroll = useRef(null);
  useLayoutEffect(() => {
    scroll.current.scrollTop = 0;
  }, [selectedProject?.path]);

  return (
    <main className="project-main project-panel">
      <div className="project-scroll" ref={scroll}>
        {selectedProject ? (
          <ProjectDetails
            project={selectedProject}
            runningCommands={runningCommands}
            onExecuteCommand={onExecuteCommand}
            onStopCommand={onStopCommand}
            onGetInstalledVersions={onGetInstalledVersions}
          />
        ) : (
          <WelcomeScreen onAddWorkspace={onAddWorkspace} />
        )}
        <ScriptRuns />
      </div>
    </main>
  );
}

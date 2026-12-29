import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

export default function ProjectTip({ item, details, children }) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>{children}</TooltipTrigger>
        <TooltipContent side="bottom" align="start" collisionPadding={12} className="project-tip">
          <strong>{item.name}</strong>
          <code>{item.path}</code>
          {details && <p>{details}</p>}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

import { SelectContent, SelectGroup, SelectLabel } from '@/components/ui/select';

export default function EnvironmentMenu({ label, children }) {
  return (
    <SelectContent className="project-picker" align="start" collisionPadding={10}>
      <SelectGroup>
        <SelectLabel>{label}</SelectLabel>
        {children}
      </SelectGroup>
    </SelectContent>
  );
}

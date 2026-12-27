import { create } from "zustand";

// This state lives beyond the details pane so navigation cannot interrupt a refresh.
export const useBranchState = create(() => ({ busy: {} }));

export const isBranchBusy = (path) => Boolean(useBranchState.getState().busy[path]);

export async function withBranchChange(path, change) {
  if (isBranchBusy(path)) return;
  useBranchState.setState(({ busy }) => ({ busy: { ...busy, [path]: true } }));
  try {
    return await change();
  } finally {
    useBranchState.setState(({ busy }) => {
      const next = { ...busy };
      delete next[path];
      return { busy: next };
    });
  }
}

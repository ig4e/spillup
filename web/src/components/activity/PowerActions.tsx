import { Lock, Moon, Power, RotateCcw } from "lucide-react";
import { api } from "../../lib/api";
import { targetOf } from "../../lib/fleet";
import { useAction } from "../../lib/hooks";
import type { Machine, PowerAction } from "../../lib/types";
import { useConfirm } from "../Confirm";
import type { MenuAction } from "../Menu";

type Asked = Exclude<PowerAction, "lock">;

const questions: Record<Asked, { title: (name: string) => string; body: string; confirm: string }> = {
  sleep: { title: name => `Put ${name} to sleep?`, body: "It can’t be reached until it’s awake again.", confirm: "Sleep" },
  restart: { title: name => `Restart ${name}?`, body: "Everything open on it closes, and unsaved work is lost.", confirm: "Restart" },
  shutdown: { title: name => `Shut down ${name}?`, body: "Everything open on it closes, and unsaved work is lost.", confirm: "Shut Down" },
};

/** Lock, sleep, restart and shut down, asking first where work could be lost. */
export function usePowerActions(machine?: Machine): { actions: MenuAction[]; dialog: React.ReactNode } {
  const { run } = useAction();
  const { ask, dialog } = useConfirm();
  if (!machine) return { actions: [], dialog };
  const does = (action: PowerAction) => run(action, () => api.power(targetOf(machine), action));
  const sure = (action: Asked) => () => {
    const q = questions[action];
    ask({ title: q.title(machine.name), body: q.body, confirm: q.confirm, run: () => does(action) });
  };
  return { dialog, actions: [
    { id: "lock", label: "Lock Screen", icon: <Lock />, apart: true, onSelect: () => void does("lock") },
    { id: "sleep", label: "Sleep…", icon: <Moon />, onSelect: sure("sleep") },
    { id: "restart", label: "Restart…", icon: <RotateCcw />, onSelect: sure("restart") },
    { id: "shutdown", label: "Shut Down…", icon: <Power />, destructive: true, onSelect: sure("shutdown") },
  ] };
}

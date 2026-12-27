import { Check, RotateCw, X } from "lucide-react";
import type { Uploads } from "../lib/uploads";
import { ProgressLine } from "./Progress";
import { bytes } from "../lib/format";

export function UploadList({ uploads }: { uploads: Uploads }) {
  return (
    <ul className="flex flex-col gap-3" aria-label="Files being sent">
      {uploads.items.map(u => (
        <li key={u.id} className="min-w-0">
          <div className="mb-1.5 flex items-center gap-2 text-[13px]">
            <span className="min-w-0 flex-1 truncate font-medium">{u.name}</span>
            <span className="shrink-0 tabular-nums opacity-65">{u.state === "done" ? "Sent" : u.state === "failed" ? "Stopped" : u.state === "waiting" ? "Waiting" : `${bytes(u.sent)} of ${bytes(u.size)}`}</span>
            {u.state === "failed" ? <button type="button" aria-label={`Send ${u.name} again`} className="round-icon" onClick={() => uploads.retry(u.id)}><RotateCw /></button> : null}
            {u.state === "done" ? <Check className="size-4 text-success" aria-hidden /> : <button type="button" aria-label={`Cancel ${u.name}`} className="round-icon" onClick={() => uploads.cancel(u.id)}><X /></button>}
          </div>
          <ProgressLine label={`Sending ${u.name}`} value={u.state === "waiting" ? 0 : u.size ? u.sent / u.size : u.state === "done" ? 1 : undefined} tone={u.state === "failed" ? "danger" : u.state === "done" ? "success" : "accent"} />
          {u.problem ? <p role="alert" className="mt-1 break-words text-[12px] text-danger">{u.problem}</p> : null}
        </li>
      ))}
    </ul>
  );
}

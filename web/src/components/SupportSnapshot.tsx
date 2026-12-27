import { FileDown } from "lucide-react";
import { useState } from "react";
import { useOverview } from "../lib/overview";
import { api, ApiError } from "../lib/api";
import { supportSnapshot } from "../lib/support-snapshot";
import type { Doctor } from "../lib/types";
import { Button } from "./Button";
import { Sheet } from "./Sheet";
import { Group, IconTile, Row } from "./ui";

function optionalHistory<T>(promise: Promise<T[]>) {
  return promise.then(values => Array.isArray(values) ? values : null).catch(error => {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) throw error;
    return null;
  });
}

export function SupportSnapshot({ doctor, stale }: { doctor?: Doctor; stale: boolean }) {
  const { data: overview } = useOverview();
  const [preview, setPreview] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);

  const prepare = async () => {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const [actions, jobs, health] = await Promise.all([
        optionalHistory(api.recentActivity()), optionalHistory(api.jobHistory()), optionalHistory(api.healthHistory()),
      ]);
      setUnavailable(!doctor || !overview || actions === null || jobs === null || health === null);
      setPreview(JSON.stringify(supportSnapshot({ now: new Date(), overview, doctor, staleChecks: stale, actions, jobs, health }), null, 2));
    } catch (error) {
      setError(error instanceof ApiError ? "This session cannot access the snapshot." : "Couldn’t prepare a snapshot. Check the machine and try again.");
    } finally {
      setPending(false);
    }
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([preview + "\n"], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "spillup-support.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return <>
    <Group title="Support" footer={error ? <span role="alert">{error}</span> : undefined}>
      <Row icon={<IconTile icon={FileDown} color="blue" />} title="Support Snapshot" busy={pending} onPress={pending ? undefined : () => void prepare()} />
    </Group>
    <Sheet wide open={!!preview} onClose={() => setPreview("")} title="Support Snapshot" actions={<Button size="lg" className="w-full" icon={<FileDown />} onPress={download}>Download</Button>}>
      <div className="grid gap-3 text-[14px]">
        <p className="opacity-70">Machines have made-up names in it. Nothing is sent anywhere: share the file yourself.{unavailable ? " Readings that were missing appear as null." : ""}</p>
        <pre aria-label="Snapshot" tabIndex={0} className="code">{preview}</pre>
      </div>
    </Sheet>
  </>;
}

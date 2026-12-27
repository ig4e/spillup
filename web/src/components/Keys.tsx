import { KeyRound, Lock } from "lucide-react";
import { useState } from "react";
import { api } from "../lib/api";
import type { Keys } from "../lib/types";
import { CopyButton, Group, IconTile, Row } from "./ui";

export function KeysGroup() {
  const [keys, setKeys] = useState<Keys | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const reveal = async () => {
    setLoading(true);
    try {
      setKeys(await api.keys());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const secret = (value?: string) =>
    value ? (
      <span className="flex items-center gap-0.5">
        <span className="max-w-52 truncate font-mono text-[12px] text-muted">{value}</span>
        <CopyButton value={value} />
      </span>
    ) : (
      <span className="font-mono text-muted">••••••••••••</span>
    );

  return (
    <Group
      title="Keys"
      footer={error ?? "A new machine asks for the API key during setup; a new standby also asks for the dashboard password. Keep both private."}
    >
      <Row icon={<IconTile icon={KeyRound} color="yellow" />} title="API key" accessory={secret(keys?.api_key)} />
      <Row
        icon={<IconTile icon={Lock} color="red" />}
        title="Dashboard password"
        subtitle={keys && !keys.management_password ? "Kept only on the main machine and standbys" : undefined}
        accessory={keys && !keys.management_password ? undefined : secret(keys?.management_password)}
      />
      {keys ? (
        <Row title="Hide Keys" tone="accent" onPress={() => setKeys(null)} />
      ) : (
        <Row title="Show Keys" tone="accent" busy={loading} onPress={loading ? undefined : reveal} />
      )}
    </Group>
  );
}

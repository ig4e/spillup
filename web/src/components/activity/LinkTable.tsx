import { Cable, Shield, Wifi } from "lucide-react";
import type { CSSProperties } from "react";
import { bytes, rate } from "../../lib/format";
import type { NetworkLink } from "../../lib/types";
import { LoadingPane } from "../Progress";

const iconOf = (name: string) => /^(wl|wi-?fi)/i.test(name) ? Wifi : /^(tailscale|wg|tun)/i.test(name) ? Shield : Cable;

/** What goes through each network card. Systems don't tell which program it belongs to. */
export function LinkTable({ links }: { links?: NetworkLink[] }) {
  return (
    <div className="monitor-table" style={{ "--columns": "minmax(0, 1fr) 122px 122px 122px 122px" } as CSSProperties}>
      <div className="monitor-head"><span data-name>Connection</span><span>Received/sec</span><span data-extra>Sent/sec</span><span data-extra>Rcvd Bytes</span><span data-extra>Sent Bytes</span></div>
      {links ? <div className="monitor-rows">{links.map((l, i) => {
        const Icon = iconOf(l.name);
        return (
          <div key={l.name} className="monitor-row" data-odd={i % 2 === 0 || undefined}>
            <span data-name><span className="process-icon tile tile--plain" aria-hidden><Icon /></span><span>{l.name}<small>{rate(l.tx_rate)} sent</small></span></span>
            <span>{rate(l.rx_rate)}</span><span data-extra>{rate(l.tx_rate)}</span><span data-extra>{bytes(l.rx)}</span><span data-extra>{bytes(l.tx)}</span>
          </div>
        );
      })}</div> : <LoadingPane>Reading the network…</LoadingPane>}
    </div>
  );
}

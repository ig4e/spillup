import { PageBar } from "../components/PageBar";
import { MCPServers } from "../components/MCPServers";


export function MCPPage() {
  return (
    <>
      <PageBar title="MCP Servers" />
      <MCPServers />
    </>
  );
}

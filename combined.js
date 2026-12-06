// Runs the API server and the MCP server inside ONE Node process, saving a whole Node
// runtime's baseline memory. Each module still opens its own port (PORT / MCP_PORT) and the
// MCP server still talks to the API over HTTP (BABY_API_URL), so behaviour is unchanged.
// Used by the combined PM2 app when MCP_COMBINED=true — see ecosystem.config.js / doc/pm2.md.
require('./dist/index.js');
require('./dist/mcp-server/index.js');

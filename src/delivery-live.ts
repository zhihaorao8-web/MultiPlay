// Trusted host preload only. Neither the CLI nor the MCP server imports this module.
import { attachDeliveryHost } from './delivery.js';
import { officialTransport } from './delivery-process.js';

attachDeliveryHost({mode:'live',transport:(permission,guard)=>officialTransport(permission,guard)});

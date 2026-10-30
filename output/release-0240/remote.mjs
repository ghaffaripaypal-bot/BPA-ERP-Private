import {createRequire} from 'node:module';
import {liaraToken} from '../../scripts/lib/liara-api.mjs';
import {createReleaseRemote} from '../../scripts/lib/liara-release-exec.mjs';
const require=createRequire(new URL('../../deployment/liara-tools/package.json',import.meta.url));
export const remote=createReleaseRemote({WebSocket:require('ws'),token:await liaraToken()});

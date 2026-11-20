import {releaseMessage} from './identity.mjs';

export function exactReadyMetadata({releaseResponse, history, provider, expected}) {
  const fail = code => { throw Error(code); };
  if (!expected || !/^\d+\.\d+\.\d+$/.test(expected.version || '') || !expected.releaseId || !expected.commit) fail('EXPECTED_IDENTITY_REQUIRED');
  const state = releaseResponse?.release ?? releaseResponse;
  if (!state || state.state !== 'READY') fail('EXACT_RELEASE_NOT_READY');
  for (const key of ['id', '_id']) if (state[key] !== undefined && state[key] !== expected.releaseId) fail('STATE_RELEASE_ID_MISMATCH');
  const records = history?.releases;
  if (!Array.isArray(records)) fail('RELEASE_HISTORY_REQUIRED');
  const matches = records.filter(row => row?._id === expected.releaseId);
  if (matches.length !== 1) fail('EXACT_HISTORY_RECORD_REQUIRED');
  const row = matches[0], message = releaseMessage(expected.version, expected.commit);
  if (row.state !== 'READY' || row.message !== message) fail('HISTORY_IDENTITY_MISMATCH');
  if (typeof row.tag !== 'string' || !/^v[0-9]+$/.test(row.tag)) fail('HISTORY_TAG_REQUIRED');
  if (expected.tag !== null && expected.tag !== undefined && row.tag !== expected.tag) fail('EXPECTED_TAG_MISMATCH');
  if (history.currentRelease !== expected.releaseId || provider?.currentRelease !== expected.releaseId) fail('CURRENT_RELEASE_MISMATCH');
  if (records[0]?._id !== expected.releaseId || provider?.latest?.id !== expected.releaseId) fail('LATEST_RELEASE_MISMATCH');
  if (provider.latest.state !== 'READY' || provider.latest.message !== message || provider.latest.tag !== row.tag) fail('LATEST_METADATA_MISMATCH');
  if (state.message !== undefined && state.message !== message) fail('STATE_MESSAGE_MISMATCH');
  if (state.tag !== undefined && state.tag !== row.tag) fail('STATE_TAG_MISMATCH');
  return {
    releaseId: expected.releaseId,
    state: 'READY',
    commit: expected.commit,
    version: expected.version,
    tag: row.tag,
    message,
    metadataSource: 'exact release-history record; READY from release-state endpoint',
    stateMetadataPresent: {message: state.message !== undefined, tag: state.tag !== undefined},
  };
}
